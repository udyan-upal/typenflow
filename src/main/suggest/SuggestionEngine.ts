import crypto from 'node:crypto';
import type { EventsRepo } from '../db/repos/events';
import type { AppSettings, GhostColorPreset, SettingsRepo } from '../db/repos/settings';
import type { CompletionEngine } from '../engines/types';
import type { HelperBridge } from '../helper/HelperBridge';
import type { HelperContext } from '../helper/types';
import type { AppRulesService } from '../rules/AppRules';
import { countWords, matchTypeThrough, splitNextWord } from './accept';
import { shouldSuggest } from './gates';
import { extractPartialWord, postProcessSuggestion } from './postprocess';

export type EngineState = 'IDLE' | 'DEBOUNCING' | 'REQUESTING' | 'SHOWING';

export interface OverlayRenderPayload {
  hidden: boolean;
  text?: string;
  caret?: HelperContext['caret'];
  field?: HelperContext['field'];
  font?: HelperContext['font'];
  ghostColor?: GhostColorPreset;
}

export class SuggestionEngine {
  private state: EngineState = 'IDLE';
  private debounceTimer: NodeJS.Timeout | null = null;
  private abortController: AbortController | null = null;

  private activeSuggestion = '';
  private activeBefore = '';
  private activeCtx: HelperContext | null = null;
  private keepRemainderUntil = 0;
  private zeroDebounceNext = false;

  // Small LRU cache: hash(before tail 300 + bundleId + length) -> suggestion
  private cache = new Map<string, string>();
  private readonly maxCacheEntries = 100;

  constructor(
    private readonly helper: HelperBridge,
    private readonly engine: CompletionEngine,
    private readonly settingsRepo: SettingsRepo,
    private readonly appRules: AppRulesService,
    private readonly eventsRepo: EventsRepo,
    private readonly onOverlay: (payload: OverlayRenderPayload) => void
  ) {}

  handleContext(ctx: HelperContext): void {
    const settings = this.settingsRepo.getAll();
    const appDecision = this.appRules.evaluate(ctx, settings);
    const gate = shouldSuggest(ctx, settings, appDecision);

    if (!gate.pass) {
      this.dismiss('none');
      return;
    }

    // 1. Right after a partial Tab accept, keep the remainder and move to new caret
    if (this.activeSuggestion && Date.now() < this.keepRemainderUntil) {
      this.activeCtx = ctx;
      this.activeBefore = ctx.before;
      this.state = 'SHOWING';
      this.showSuggestion(ctx, this.activeSuggestion);
      return;
    }
    this.keepRemainderUntil = 0;

    // 2. Type-through: if user typed characters matching the prefix of the suggestion, shrink in place
    if (this.state === 'SHOWING' && this.activeSuggestion) {
      const remaining = matchTypeThrough(this.activeBefore, ctx.before, this.activeSuggestion);
      if (remaining !== null) {
        this.activeCtx = ctx;
        this.activeBefore = ctx.before;
        if (remaining.length > 0) {
          this.activeSuggestion = remaining;
          this.showSuggestion(ctx, remaining);
          return;
        }
        // User typed through the entire suggestion
        this.dismiss('none');
        return;
      }
      // Diverged: log typed_over
      this.eventsRepo.log({
        bundleId: ctx.bundleId,
        engine: this.engine.id,
        type: 'typed_over',
      });
    }

    // 3. Check LRU cache first
    const cacheKey = this.makeCacheKey(ctx.before, ctx.bundleId, settings.length);
    const cached = this.cache.get(cacheKey);
    if (cached) {
      this.cancelInFlight();
      this.activeCtx = ctx;
      this.activeBefore = ctx.before;
      this.activeSuggestion = cached;
      this.state = 'SHOWING';
      this.showSuggestion(ctx, cached);
      return;
    }

    // 4. Schedule debounced model request
    this.cancelInFlight();
    this.activeCtx = ctx;
    this.activeBefore = ctx.before;
    this.state = 'DEBOUNCING';

    const delay = this.zeroDebounceNext ? 0 : Math.max(0, settings.debounceMs);
    this.zeroDebounceNext = false;

    this.debounceTimer = setTimeout(() => {
      this.debounceTimer = null;
      void this.requestSuggestion(ctx, settings, appDecision.kind, cacheKey);
    }, delay);
  }

  handleTyping(): void {
    // Hide stale overlay visually on keystroke; keep activeSuggestion/activeBefore
    // briefly so the incoming `ctx` can perform type-through matching!
    this.cancelInFlight();
    this.onOverlay({ hidden: true });
  }

  handleMouseOrFocus(): void {
    this.dismiss('none');
  }

  handleNoContext(): void {
    this.dismiss('none');
  }

  handleKey(k: 'tab' | 'shifttab' | 'grave' | 'esc' | 'digit' | 'up' | 'down' | 'enter' | 'trigger'): void {
    if (k === 'esc') {
      this.dismiss('dismissed');
      return;
    }

    if (this.state !== 'SHOWING' || !this.activeSuggestion || !this.activeCtx) {
      this.dismiss('none');
      return;
    }

    const settings = this.settingsRepo.getAll();
    const ctx = this.activeCtx;

    // Shift+Tab or backtick (`) always accepts the whole suggestion;
    // Tab accepts whole line only if `tabAcceptsWholeLine` is enabled, else next word.
    const acceptAll =
      k === 'shifttab' ||
      k === 'grave' ||
      (k === 'tab' && settings.tabAcceptsWholeLine);

    if (acceptAll) {
      const full = this.activeSuggestion;
      this.eventsRepo.log({
        bundleId: ctx.bundleId,
        engine: this.engine.id,
        type: 'accept_all',
        words: countWords(full),
        chars: full.length,
      });
      this.keepRemainderUntil = 0;
      this.zeroDebounceNext = true;
      this.dismiss('none');
      this.helper.send({ c: 'insert', text: full, back: 0 });
      return;
    }

    if (k === 'tab') {
      const { head, rest } = splitNextWord(this.activeSuggestion);
      this.eventsRepo.log({
        bundleId: ctx.bundleId,
        engine: this.engine.id,
        type: 'accept_word',
        words: countWords(head),
        chars: head.length,
      });
      this.helper.send({ c: 'insert', text: head, back: 0 });
      if (rest.length > 0) {
        this.activeSuggestion = rest;
        this.keepRemainderUntil = Date.now() + 600;
        this.showSuggestion(ctx, rest);
      } else {
        this.keepRemainderUntil = 0;
        this.zeroDebounceNext = true;
        this.dismiss('none');
      }
    }
  }

  dismiss(logReason: 'dismissed' | 'none' = 'none'): void {
    if (logReason === 'dismissed' && this.state === 'SHOWING' && this.activeCtx) {
      this.eventsRepo.log({
        bundleId: this.activeCtx.bundleId,
        engine: this.engine.id,
        type: 'dismissed',
      });
    }
    this.cancelInFlight();
    this.state = 'IDLE';
    this.activeSuggestion = '';
    this.keepRemainderUntil = 0;
    this.helper.disarm();
    this.onOverlay({ hidden: true });
  }

  private cancelInFlight(): void {
    if (this.debounceTimer) {
      clearTimeout(this.debounceTimer);
      this.debounceTimer = null;
    }
    if (this.abortController) {
      this.abortController.abort();
      this.abortController = null;
    }
  }

  private async requestSuggestion(
    ctx: HelperContext,
    settings: AppSettings,
    appKind: AppSettings['engine'] extends string ? import('../db/repos/appRules').AppKind : never,
    cacheKey: string
  ): Promise<void> {
    const controller = new AbortController();
    this.abortController = controller;
    this.state = 'REQUESTING';

    const appName = this.helper.status.activeApp.name || ctx.bundleId;
    const req = {
      before: ctx.before,
      after: ctx.after,
      app: {
        bundleId: ctx.bundleId,
        name: appName,
        kind: appKind,
        windowTitle: ctx.windowTitle || '',
      },
      partialWord: extractPartialWord(ctx.before),
      length: settings.length,
      personal: {
        vocab: [],
        samples: [],
        aboutMe: settings.aboutMe,
      },
    };

    try {
      const result = await this.engine.complete(req, controller.signal, (partialRaw) => {
        if (controller.signal.aborted) return;
        const cleaned = postProcessSuggestion(partialRaw, ctx.before, settings.length);
        if (cleaned) {
          this.activeSuggestion = cleaned;
          this.state = 'SHOWING';
          this.showSuggestion(ctx, cleaned);
        }
      });

      if (controller.signal.aborted) return;

      const finalText = postProcessSuggestion(result.text, ctx.before, settings.length);
      if (!finalText) {
        this.dismiss('none');
        return;
      }

      this.putCache(cacheKey, finalText);
      this.activeSuggestion = finalText;
      this.state = 'SHOWING';
      this.showSuggestion(ctx, finalText);
      this.eventsRepo.log({
        bundleId: ctx.bundleId,
        engine: result.engine,
        type: 'shown',
        latencyMs: result.latencyMs,
      });
    } catch (err) {
      if (controller.signal.aborted) return;
      console.error('[SuggestionEngine] completion error:', err);
      this.dismiss('none');
    } finally {
      if (this.abortController === controller) {
        this.abortController = null;
      }
    }
  }

  private showSuggestion(ctx: HelperContext, text: string): void {
    const ghostColor = this.settingsRepo.get('ghostColor');
    this.onOverlay({
      hidden: false,
      text,
      caret: ctx.caret,
      field: ctx.field,
      font: ctx.font,
      ghostColor,
    });
    this.helper.armSuggestion();
  }

  private makeCacheKey(before: string, bundleId: string, length: string): string {
    const tail = before.slice(-300);
    return crypto
      .createHash('sha1')
      .update(`${bundleId}|${length}|${tail}`)
      .digest('hex');
  }

  private putCache(key: string, value: string): void {
    if (this.cache.has(key)) {
      this.cache.delete(key);
    } else if (this.cache.size >= this.maxCacheEntries) {
      const oldestKey = this.cache.keys().next().value;
      if (oldestKey) this.cache.delete(oldestKey);
    }
    this.cache.set(key, value);
  }
}
