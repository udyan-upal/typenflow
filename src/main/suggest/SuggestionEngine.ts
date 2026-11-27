import crypto from 'node:crypto';
import type { EventsRepo } from '../db/repos/events';
import type { AppSettings, GhostColorPreset, SettingsRepo } from '../db/repos/settings';
import { EmojiSearch, matchEmojiTrigger, type EmojiCandidate } from '../emoji/EmojiSearch';
import type { CompletionEngine } from '../engines/types';
import type { HelperBridge } from '../helper/HelperBridge';
import type { HelperContext, TypoPayload } from '../helper/types';
import type { AppRulesService } from '../rules/AppRules';
import { countWords, matchTypeThrough, splitNextWord } from './accept';
import { shouldSuggest } from './gates';
import { extractPartialWord, postProcessSuggestion } from './postprocess';

export type EngineState = 'IDLE' | 'DEBOUNCING' | 'REQUESTING' | 'SHOWING' | 'TYPO' | 'EMOJI';

export interface OverlayRenderPayload {
  hidden: boolean;
  mode?: 'ghost' | 'typo' | 'emoji';
  text?: string;
  alternatives?: string[];
  typo?: TypoPayload;
  emojis?: EmojiCandidate[];
  selectedEmojiIndex?: number;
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
  private activeAlternatives: string[] = [];
  private activePartialWord = '';
  private activeTypo: TypoPayload | null = null;
  private dismissedTypoKey = '';

  private activeEmojis: EmojiCandidate[] = [];
  private activeEmojiReplaceLen = 0;
  private selectedEmojiIndex = 0;

  private activeBefore = '';
  private activeCtx: HelperContext | null = null;
  private keepRemainderUntil = 0;
  private zeroDebounceNext = false;

  private readonly emojiSearch = new EmojiSearch();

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

    // 0. Emoji picker (:shortcode) takes top priority when enabled and app is allowed
    if (
      settings.enabled &&
      settings.emoji &&
      appDecision.allowed &&
      ctx.selLen === 0 &&
      ctx.caret
    ) {
      const emojiMatch = matchEmojiTrigger(ctx.before);
      if (emojiMatch) {
        const candidates = this.emojiSearch.search(emojiMatch.query, 5);
        if (candidates.length > 0) {
          this.cancelInFlight();
          this.activeCtx = ctx;
          this.activeBefore = ctx.before;
          this.activeEmojis = candidates;
          this.activeEmojiReplaceLen = emojiMatch.replaceLen;
          this.selectedEmojiIndex = 0;
          this.activeSuggestion = '';
          this.activeAlternatives = [];
          this.activeTypo = null;
          this.state = 'EMOJI';
          this.renderEmojiPicker(ctx);
          return;
        }
      }
    }

    const gate = shouldSuggest(ctx, settings, appDecision);
    if (!gate.pass) {
      this.dismiss('none');
      return;
    }

    // 1. Typo correction pill takes priority over normal completion (PLAN.md Section 8.4)
    if (settings.typoFix && ctx.typo) {
      const typoKey = `${ctx.bundleId}:${ctx.typo.word}:${ctx.before.slice(-30)}`;
      if (typoKey !== this.dismissedTypoKey) {
        this.cancelInFlight();
        this.activeCtx = ctx;
        this.activeBefore = ctx.before;
        this.activeTypo = ctx.typo;
        this.activeSuggestion = '';
        this.activeAlternatives = [];
        this.state = 'TYPO';
        this.onOverlay({
          hidden: false,
          mode: 'typo',
          typo: ctx.typo,
          caret: ctx.caret,
          field: ctx.field,
          font: ctx.font,
        });
        this.helper.arm({ tab: true, esc: true });
        return;
      }
    } else {
      this.activeTypo = null;
      this.dismissedTypoKey = '';
    }

    // Compute mid-word alternatives (1–5) from helper spellchecker completions
    const partialWord = extractPartialWord(ctx.before);
    const alternatives =
      settings.alternatives && partialWord.length >= 2 && Array.isArray(ctx.wordCompletions)
        ? ctx.wordCompletions
            .filter((w) => w.toLowerCase() !== partialWord.toLowerCase())
            .slice(0, 5)
        : [];
    this.activePartialWord = partialWord;
    this.activeAlternatives = alternatives;

    // 2. Right after a partial Tab accept, keep the remainder and move to new caret
    if (this.activeSuggestion && Date.now() < this.keepRemainderUntil) {
      this.activeCtx = ctx;
      this.activeBefore = ctx.before;
      this.state = 'SHOWING';
      this.showSuggestion(ctx, this.activeSuggestion);
      return;
    }
    this.keepRemainderUntil = 0;

    // 3. Type-through: if user typed characters matching the prefix of the suggestion, shrink in place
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
        this.dismiss('none');
        return;
      }
      this.eventsRepo.log({
        bundleId: ctx.bundleId,
        engine: this.engine.id,
        type: 'typed_over',
      });
    }

    // 4. Check LRU cache first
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

    // 5. Show mid-word alternatives immediately while waiting for the model
    if (alternatives.length > 0) {
      this.activeCtx = ctx;
      this.activeBefore = ctx.before;
      this.onOverlay({
        hidden: false,
        mode: 'ghost',
        text: '',
        alternatives,
        caret: ctx.caret,
        field: ctx.field,
        font: ctx.font,
        ghostColor: settings.ghostColor,
      });
      this.helper.arm({ digits: alternatives.length, esc: true });
    }

    // 6. Schedule debounced model request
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
    // briefly so the incoming `ctx` can perform type-through matching.
    this.cancelInFlight();
    this.onOverlay({ hidden: true });
  }

  handleMouseOrFocus(): void {
    this.dismiss('none');
  }

  handleNoContext(): void {
    this.dismiss('none');
  }

  handleKey(
    k: 'tab' | 'shifttab' | 'grave' | 'esc' | 'digit' | 'up' | 'down' | 'enter' | 'trigger',
    n?: number
  ): void {
    if (k === 'esc') {
      if (this.state === 'TYPO' && this.activeTypo && this.activeCtx) {
        this.dismissedTypoKey = `${this.activeCtx.bundleId}:${this.activeTypo.word}:${this.activeCtx.before.slice(-30)}`;
      }
      this.dismiss('dismissed');
      return;
    }

    // Handle Emoji Picker keys
    if (this.state === 'EMOJI' && this.activeCtx && this.activeEmojis.length > 0) {
      if (k === 'up') {
        this.selectedEmojiIndex =
          (this.selectedEmojiIndex - 1 + this.activeEmojis.length) % this.activeEmojis.length;
        this.renderEmojiPicker(this.activeCtx);
        return;
      }
      if (k === 'down') {
        this.selectedEmojiIndex = (this.selectedEmojiIndex + 1) % this.activeEmojis.length;
        this.renderEmojiPicker(this.activeCtx);
        return;
      }
      if (k === 'tab' || k === 'enter') {
        const chosen = this.activeEmojis[this.selectedEmojiIndex];
        if (chosen) this.acceptEmoji(chosen);
        return;
      }
      if (k === 'digit' && typeof n === 'number' && n >= 1 && n <= this.activeEmojis.length) {
        const chosen = this.activeEmojis[n - 1];
        if (chosen) this.acceptEmoji(chosen);
        return;
      }
      this.dismiss('none');
      return;
    }

    // Handle Typo Correction Pill (Tab applies fix)
    if (this.state === 'TYPO' && this.activeTypo && this.activeCtx) {
      if (k === 'tab') {
        const typo = this.activeTypo;
        const ctx = this.activeCtx;
        const insertText = `${typo.fix}${typo.trail}`;
        this.eventsRepo.log({
          bundleId: ctx.bundleId,
          engine: 'spellcheck',
          type: 'typo_fix',
          words: 1,
          chars: typo.fix.length,
        });
        this.dismiss('none');
        this.helper.send({ c: 'insert', text: insertText, back: typo.back });
        return;
      }
      this.dismiss('none');
      return;
    }

    // Handle Word Alternatives (digits 1–5 while mid-word)
    if (
      k === 'digit' &&
      typeof n === 'number' &&
      n >= 1 &&
      n <= this.activeAlternatives.length &&
      this.activeCtx &&
      this.activePartialWord.length > 0
    ) {
      const chosen = this.activeAlternatives[n - 1];
      const back = this.activePartialWord.length;
      this.eventsRepo.log({
        bundleId: this.activeCtx.bundleId,
        engine: 'spellcheck',
        type: 'accept_alt',
        words: 1,
        chars: chosen.length,
      });
      this.dismiss('none');
      this.helper.send({ c: 'insert', text: chosen, back });
      return;
    }

    // Handle Ghost Text Suggestion accept
    if (this.state !== 'SHOWING' || !this.activeSuggestion || !this.activeCtx) {
      this.dismiss('none');
      return;
    }

    const settings = this.settingsRepo.getAll();
    const ctx = this.activeCtx;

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
        this.activeAlternatives = [];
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
    this.activeAlternatives = [];
    this.activePartialWord = '';
    this.activeTypo = null;
    this.activeEmojis = [];
    this.activeEmojiReplaceLen = 0;
    this.selectedEmojiIndex = 0;
    this.keepRemainderUntil = 0;
    this.helper.disarm();
    this.onOverlay({ hidden: true });
  }

  private acceptEmoji(chosen: EmojiCandidate): void {
    const ctx = this.activeCtx;
    const back = this.activeEmojiReplaceLen;
    this.emojiSearch.recordUsage(chosen.emoji);
    if (ctx) {
      this.eventsRepo.log({
        bundleId: ctx.bundleId,
        engine: 'emoji',
        type: 'emoji',
        words: 1,
        chars: chosen.emoji.length,
      });
    }
    this.dismiss('none');
    this.helper.send({ c: 'insert', text: chosen.emoji, back });
  }

  private renderEmojiPicker(ctx: HelperContext): void {
    this.onOverlay({
      hidden: false,
      mode: 'emoji',
      emojis: this.activeEmojis,
      selectedEmojiIndex: this.selectedEmojiIndex,
      caret: ctx.caret,
      field: ctx.field,
      font: ctx.font,
    });
    this.helper.arm({
      tab: true,
      digits: this.activeEmojis.length,
      arrows: true,
      enter: true,
      esc: true,
    });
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
        if (this.activeAlternatives.length === 0) {
          this.dismiss('none');
        }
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
      if (this.activeAlternatives.length === 0) {
        this.dismiss('none');
      }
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
      mode: 'ghost',
      text,
      alternatives: this.activeAlternatives,
      caret: ctx.caret,
      field: ctx.field,
      font: ctx.font,
      ghostColor,
    });
    this.helper.armSuggestion(this.activeAlternatives.length);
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
