import crypto from 'node:crypto';
import type { EventsRepo } from '../db/repos/events';
import type {
  AppSettings,
  GhostColorPreset,
  SettingsRepo,
  SuggestionLength,
} from '../db/repos/settings';
import type { Snippet, SnippetsRepo } from '../db/repos/snippets';
import type { VocabRepo } from '../db/repos/vocab';
import { EmojiSearch, matchEmojiTrigger, type EmojiCandidate } from '../emoji/EmojiSearch';
import type { CompletionEngine } from '../engines/types';
import type { HelperBridge } from '../helper/HelperBridge';
import type { HelperContext, TypoPayload } from '../helper/types';
import { PASSWORD_MANAGER_BUNDLE_IDS } from '../db/repos/appRules';
import type { WritingRecorder } from '../personal/Recorder';
import { sanitizeWritingSegment } from '../personal/Sanitizer';
import type { AppRulesService } from '../rules/AppRules';
import { countWords, matchTypeThrough, splitNextWord } from './accept';
import { shouldSuggest } from './gates';
import { extractPartialWord, postProcessSuggestion } from './postprocess';

export type EngineState =
  | 'IDLE'
  | 'DEBOUNCING'
  | 'REQUESTING'
  | 'SHOWING'
  | 'TYPO'
  | 'EMOJI'
  | 'SNIPPET';

export interface OverlayRenderPayload {
  hidden: boolean;
  mode?: 'ghost' | 'typo' | 'emoji';
  text?: string;
  alternatives?: string[];
  typo?: TypoPayload;
  emojis?: EmojiCandidate[];
  selectedEmojiIndex?: number;
  caret?: HelperContext['caret'];
  caretExact?: boolean;
  field?: HelperContext['field'];
  font?: HelperContext['font'];
  ghostColor?: GhostColorPreset;
}

export interface SuggestionEngineOptions {
  vocabRepo?: VocabRepo;
  snippetsRepo?: SnippetsRepo;
  recorder?: WritingRecorder;
  isOnBattery?: () => boolean;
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
  private activeSnippet: Snippet | null = null;
  private dismissedSnippetKey = '';

  private activeEmojis: EmojiCandidate[] = [];
  private activeEmojiReplaceLen = 0;
  private selectedEmojiIndex = 0;

  private activeBefore = '';
  private activeCtx: HelperContext | null = null;
  private keepRemainderUntil = 0;
  private zeroDebounceNext = false;

  private readonly emojiSearch = new EmojiSearch();

  // Small LRU cache: hash(before tail 300 + bundleId + length + screenContext) -> suggestion
  private cache = new Map<string, string>();
  private readonly maxCacheEntries = 100;

  // In-memory only screen context cache keyed by bundleId|windowTitle (never persisted to disk)
  private screenContextCache = new Map<string, string>();
  private readonly maxScreenCacheEntries = 10;

  constructor(
    private readonly helper: HelperBridge,
    private readonly engine: CompletionEngine,
    private readonly settingsRepo: SettingsRepo,
    private readonly appRules: AppRulesService,
    private readonly eventsRepo: EventsRepo,
    private readonly onOverlay: (payload: OverlayRenderPayload) => void,
    private readonly options: SuggestionEngineOptions = {},
  ) {}

  handleContext(ctx: HelperContext, manualTrigger = false): void {
    const settings = this.settingsRepo.getAll();
    const appDecision = this.appRules.evaluate(ctx, settings);

    // Feed opt-in writing recorder (no-op if settings.learn is false)
    if (this.options.recorder && appDecision.allowed) {
      this.options.recorder.observeContext(ctx, appDecision.kind, appDecision.recordAllowed);
    }

    // Effective context (in terminal AI agents, pass only the active prompt line)
    const effectiveCtx: HelperContext =
      appDecision.promptOverride !== undefined
        ? { ...ctx, before: appDecision.promptOverride }
        : ctx;

    const onBattery = this.options.isOnBattery?.() ?? false;
    const batteryOnRequestOnly = onBattery && settings.battery.onRequestOnly;
    const effectiveLength: SuggestionLength =
      onBattery && settings.battery.shorter ? 'short' : settings.length;

    // 0. Emoji picker (:shortcode) takes top priority when enabled and app is allowed
    if (
      settings.enabled &&
      settings.emoji &&
      appDecision.allowed &&
      effectiveCtx.selLen === 0 &&
      effectiveCtx.caret
    ) {
      const emojiMatch = matchEmojiTrigger(effectiveCtx.before);
      if (emojiMatch) {
        const candidates = this.emojiSearch.search(emojiMatch.query, 5);
        if (candidates.length > 0) {
          this.cancelInFlight();
          this.activeCtx = effectiveCtx;
          this.activeBefore = effectiveCtx.before;
          this.activeEmojis = candidates;
          this.activeEmojiReplaceLen = emojiMatch.replaceLen;
          this.selectedEmojiIndex = 0;
          this.activeSuggestion = '';
          this.activeAlternatives = [];
          this.activeTypo = null;
          this.state = 'EMOJI';
          this.renderEmojiPicker(effectiveCtx);
          return;
        }
      }
    }

    // 0b. Snippets trigger match (e.g. ;sig -> full signature)
    if (
      settings.enabled &&
      appDecision.allowed &&
      this.options.snippetsRepo &&
      effectiveCtx.selLen === 0 &&
      effectiveCtx.caret
    ) {
      const matchedSnippet = this.options.snippetsRepo.matchSuffix(effectiveCtx.before);
      if (matchedSnippet) {
        const snippetKey = `${effectiveCtx.bundleId}:${matchedSnippet.trigger}:${effectiveCtx.before.slice(-30)}`;
        if (snippetKey !== this.dismissedSnippetKey) {
          this.cancelInFlight();
          this.activeCtx = effectiveCtx;
          this.activeBefore = effectiveCtx.before;
          this.activeSnippet = matchedSnippet;
          this.activeSuggestion = '';
          this.activeAlternatives = [];
          this.activeTypo = null;
          this.state = 'SNIPPET';
          const flatPreview = matchedSnippet.body.replace(/\s+/g, ' ').trim();
          const preview = flatPreview.length > 44 ? `${flatPreview.slice(0, 44)}…` : flatPreview;
          this.onOverlay({
            hidden: false,
            mode: 'typo',
            typo: {
              word: matchedSnippet.trigger,
              back: matchedSnippet.trigger.length,
              len: matchedSnippet.trigger.length,
              fix: preview,
              trail: '',
              partial: false,
            },
            caret: effectiveCtx.caret,
            field: effectiveCtx.field,
            font: effectiveCtx.font,
          });
          this.helper.arm({ tab: true, enter: true, esc: true, trigger: batteryOnRequestOnly });
          return;
        }
      } else {
        this.activeSnippet = null;
        this.dismissedSnippetKey = '';
      }
    }

    const gate = shouldSuggest(effectiveCtx, settings, appDecision);
    if (!gate.pass) {
      this.dismiss('none');
      return;
    }

    // 1. Typo correction pill takes priority over normal completion
    if (settings.typoFix && effectiveCtx.typo) {
      const typoKey = `${effectiveCtx.bundleId}:${effectiveCtx.typo.word}:${effectiveCtx.before.slice(-30)}`;
      if (typoKey !== this.dismissedTypoKey) {
        this.cancelInFlight();
        this.activeCtx = effectiveCtx;
        this.activeBefore = effectiveCtx.before;
        this.activeTypo = effectiveCtx.typo;
        this.activeSuggestion = '';
        this.activeAlternatives = [];
        this.state = 'TYPO';
        this.onOverlay({
          hidden: false,
          mode: 'typo',
          typo: effectiveCtx.typo,
          caret: effectiveCtx.caret,
          field: effectiveCtx.field,
          font: effectiveCtx.font,
        });
        this.helper.arm({ tab: true, esc: true, trigger: batteryOnRequestOnly });
        return;
      }
    } else {
      this.activeTypo = null;
      this.dismissedTypoKey = '';
    }

    // Compute mid-word alternatives (1–5) from helper spellchecker completions
    const partialWord = extractPartialWord(effectiveCtx.before);
    const alternatives =
      settings.alternatives &&
      partialWord.length >= 2 &&
      Array.isArray(effectiveCtx.wordCompletions)
        ? effectiveCtx.wordCompletions
            .filter((w) => w.toLowerCase() !== partialWord.toLowerCase())
            .slice(0, 5)
        : [];
    this.activePartialWord = partialWord;
    this.activeAlternatives = alternatives;

    // 2. Right after a partial Tab accept, keep the remainder and move to new caret
    if (this.activeSuggestion && Date.now() < this.keepRemainderUntil) {
      this.activeCtx = effectiveCtx;
      this.activeBefore = effectiveCtx.before;
      this.state = 'SHOWING';
      this.showSuggestion(effectiveCtx, this.activeSuggestion);
      return;
    }
    this.keepRemainderUntil = 0;

    // 3. Type-through: if user typed characters matching the prefix of the suggestion, shrink in place
    if (this.state === 'SHOWING' && this.activeSuggestion) {
      const remaining = matchTypeThrough(
        this.activeBefore,
        effectiveCtx.before,
        this.activeSuggestion,
      );
      if (remaining !== null) {
        this.activeCtx = effectiveCtx;
        this.activeBefore = effectiveCtx.before;
        if (remaining.length > 0) {
          this.activeSuggestion = remaining;
          this.showSuggestion(effectiveCtx, remaining);
          return;
        }
        this.dismiss('none');
        return;
      }
      this.eventsRepo.log({
        bundleId: effectiveCtx.bundleId,
        engine: this.engine.id,
        type: 'typed_over',
      });
    }

    // Battery on-request-only gate: arm Option+Tab trigger and wait for explicit manualTrigger
    if (batteryOnRequestOnly && !manualTrigger) {
      this.cancelInFlight();
      this.activeCtx = effectiveCtx;
      this.activeBefore = effectiveCtx.before;
      this.state = 'IDLE';
      this.helper.arm({ trigger: true, digits: alternatives.length });
      if (alternatives.length > 0) {
        this.onOverlay({
          hidden: false,
          mode: 'ghost',
          text: '',
          alternatives,
          caret: effectiveCtx.caret,
          field: effectiveCtx.field,
          font: effectiveCtx.font,
          ghostColor: settings.ghostColor,
        });
      } else {
        this.onOverlay({ hidden: true });
      }
      return;
    }

    // 4. Check LRU cache first
    const screenContext = settings.screenContext
      ? this.screenContextCache.get(`${effectiveCtx.bundleId}|${effectiveCtx.windowTitle || ''}`)
      : undefined;
    const cacheKey = this.makeCacheKey(
      effectiveCtx.before,
      effectiveCtx.bundleId,
      effectiveLength,
      screenContext,
    );
    const cached = this.cache.get(cacheKey);
    if (cached) {
      this.cancelInFlight();
      this.activeCtx = effectiveCtx;
      this.activeBefore = effectiveCtx.before;
      this.activeSuggestion = cached;
      this.state = 'SHOWING';
      this.showSuggestion(effectiveCtx, cached);
      return;
    }

    // 5. Show mid-word alternatives immediately while waiting for the model
    if (alternatives.length > 0) {
      this.activeCtx = effectiveCtx;
      this.activeBefore = effectiveCtx.before;
      this.onOverlay({
        hidden: false,
        mode: 'ghost',
        text: '',
        alternatives,
        caret: effectiveCtx.caret,
        field: effectiveCtx.field,
        font: effectiveCtx.font,
        ghostColor: settings.ghostColor,
      });
      this.helper.arm({ digits: alternatives.length, esc: true, trigger: batteryOnRequestOnly });
    }

    // 6. Schedule debounced model request
    this.cancelInFlight();
    this.activeCtx = effectiveCtx;
    this.activeBefore = effectiveCtx.before;
    this.state = 'DEBOUNCING';

    const delay = manualTrigger || this.zeroDebounceNext ? 0 : Math.max(0, settings.debounceMs);
    this.zeroDebounceNext = false;

    this.debounceTimer = setTimeout(() => {
      this.debounceTimer = null;
      void this.requestSuggestion(
        effectiveCtx,
        settings,
        effectiveLength,
        appDecision.kind,
        cacheKey,
      );
    }, delay);
  }

  handleScreenContext(msg: { bundleId: string; windowTitle: string; text: string }): void {
    const settings = this.settingsRepo.getAll();
    if (!settings.screenContext) return;
    if (PASSWORD_MANAGER_BUNDLE_IDS.has(msg.bundleId)) return;

    const decision = this.appRules.evaluate(
      {
        t: 'ctx',
        seq: 0,
        bundleId: msg.bundleId,
        windowTitle: msg.windowTitle,
        role: '',
        subrole: '',
        desc: '',
        elementId: 0,
        before: '',
        after: '',
        selLen: 0,
        caret: { x: 0, y: 0, w: 0, h: 0 },
        wordCompletions: [],
      },
      settings,
    );
    if (!decision.allowed) return;

    const sanitized = sanitizeWritingSegment(msg.text, msg.bundleId);
    if (!sanitized) return;

    const key = `${msg.bundleId}|${msg.windowTitle}`;
    if (this.screenContextCache.has(key)) {
      this.screenContextCache.delete(key);
    } else if (this.screenContextCache.size >= this.maxScreenCacheEntries) {
      const oldest = this.screenContextCache.keys().next().value;
      if (oldest) this.screenContextCache.delete(oldest);
    }
    this.screenContextCache.set(key, sanitized.slice(0, 800));

    // Use sanitized on-screen context for personalization vocab (never stores raw screen text or images)
    this.options.recorder?.observeScreenContext(msg.bundleId, sanitized, decision.recordAllowed);
  }

  clearScreenContext(): void {
    this.screenContextCache.clear();
  }

  handleTyping(): void {
    this.cancelInFlight();
    this.onOverlay({ hidden: true });
  }

  handleMouseOrFocus(): void {
    this.options.recorder?.onFocusChange();
    this.dismiss('none');
  }

  handleNoContext(): void {
    this.dismiss('none');
  }

  handleKey(
    k: 'tab' | 'shifttab' | 'grave' | 'esc' | 'digit' | 'up' | 'down' | 'enter' | 'trigger',
    n?: number,
  ): void {
    // Manual Option+Tab trigger (especially in Battery on-request-only mode)
    if (k === 'trigger') {
      if (this.activeCtx) {
        this.handleContext(this.activeCtx, true);
      } else {
        this.helper.send({ c: 'refresh' });
      }
      return;
    }

    if (k === 'esc') {
      if (this.state === 'TYPO' && this.activeTypo && this.activeCtx) {
        this.dismissedTypoKey = `${this.activeCtx.bundleId}:${this.activeTypo.word}:${this.activeCtx.before.slice(-30)}`;
      }
      if (this.state === 'SNIPPET' && this.activeSnippet && this.activeCtx) {
        this.dismissedSnippetKey = `${this.activeCtx.bundleId}:${this.activeSnippet.trigger}:${this.activeCtx.before.slice(-30)}`;
      }
      this.dismiss('dismissed');
      return;
    }

    // Handle Snippet expansion (Tab or Enter replaces trigger with body)
    if (this.state === 'SNIPPET' && this.activeSnippet && this.activeCtx) {
      if (k === 'tab' || k === 'enter') {
        const snippet = this.activeSnippet;
        const ctx = this.activeCtx;
        this.eventsRepo.log({
          bundleId: ctx.bundleId,
          engine: 'snippet',
          type: 'accept_all',
          words: countWords(snippet.body),
          chars: snippet.body.length,
        });
        this.dismiss('none');
        this.helper.send({ c: 'insert', text: snippet.body, back: snippet.trigger.length });
        return;
      }
      this.dismiss('none');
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
      k === 'shifttab' || k === 'grave' || (k === 'tab' && settings.tabAcceptsWholeLine);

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
    this.activeSnippet = null;
    this.activeEmojis = [];
    this.activeEmojiReplaceLen = 0;
    this.selectedEmojiIndex = 0;
    this.keepRemainderUntil = 0;

    const settings = this.settingsRepo.getAll();
    const keepTrigger = Boolean(this.options.isOnBattery?.() && settings.battery.onRequestOnly);
    this.helper.arm({ trigger: keepTrigger });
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
    effectiveLength: SuggestionLength,
    appKind: AppSettings['engine'] extends string ? import('../db/repos/appRules').AppKind : never,
    cacheKey: string,
  ): Promise<void> {
    const controller = new AbortController();
    this.abortController = controller;
    this.state = 'REQUESTING';

    const appName = this.helper.status.activeApp.name || ctx.bundleId;
    const vocab = this.options.vocabRepo ? this.options.vocabRepo.getTopActiveTerms(40) : [];
    const screenContext = settings.screenContext
      ? this.screenContextCache.get(`${ctx.bundleId}|${ctx.windowTitle || ''}`)
      : undefined;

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
      length: effectiveLength,
      personal: {
        vocab,
        samples: [],
        aboutMe: settings.aboutMe,
      },
      screenContext,
    };

    try {
      const result = await this.engine.complete(req, controller.signal, (partialRaw) => {
        if (controller.signal.aborted) return;
        const cleaned = postProcessSuggestion(partialRaw, ctx.before, effectiveLength);
        if (cleaned) {
          this.activeSuggestion = cleaned;
          this.state = 'SHOWING';
          this.showSuggestion(ctx, cleaned);
        }
      });

      if (controller.signal.aborted) return;

      const finalText = postProcessSuggestion(result.text, ctx.before, effectiveLength);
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
    const settings = this.settingsRepo.getAll();
    const keepTrigger = Boolean(this.options.isOnBattery?.() && settings.battery.onRequestOnly);
    this.onOverlay({
      hidden: false,
      mode: 'ghost',
      text,
      alternatives: this.activeAlternatives,
      caret: ctx.caret,
      caretExact: ctx.caretExact,
      field: ctx.field,
      font: ctx.font,
      ghostColor: settings.ghostColor,
    });
    this.helper.arm({
      tab: true,
      shiftTab: true,
      digits: this.activeAlternatives.length,
      esc: true,
      trigger: keepTrigger,
    });
  }

  private makeCacheKey(
    before: string,
    bundleId: string,
    length: string,
    screenContext?: string,
  ): string {
    const tail = before.slice(-300);
    const scHead = screenContext ? screenContext.slice(0, 80) : '';
    return crypto
      .createHash('sha1')
      .update(`${bundleId}|${length}|${scHead}|${tail}`)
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
