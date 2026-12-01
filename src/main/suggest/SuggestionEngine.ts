import crypto from 'node:crypto';
import type { AppKind } from '../db/repos/appRules';
import { PASSWORD_MANAGER_BUNDLE_IDS } from '../db/repos/appRules';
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
import { buildSuggestionContext } from '../context/build';
import type { CompletionEngine, CompletionRequest } from '../engines/types';
import { effectiveWordBudget, PROMPT_VERSION } from '../engines/prompts';
import type { HelperBridge } from '../helper/HelperBridge';
import type { HelperContext, TypoPayload } from '../helper/types';
import type { WritingRecorder } from '../personal/Recorder';
import { sanitizeWritingSegment } from '../personal/Sanitizer';
import type { AppRulesService } from '../rules/AppRules';
import { countWords, matchTypeThrough, splitNextWord } from './accept';
import { shouldSuggest } from './gates';
import { extractPartialWord, postProcessSuggestion } from './postprocess';
import {
  assessFinal,
  type AssessmentInput,
  type DropReason,
  GUARD_VERSION,
  isSkipSentinel,
  isStreamPaintable,
} from './quality';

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

interface CacheEntry {
  /** `null` is a negative tombstone: this key is known to produce nothing useful. */
  text: string | null;
  at: number;
}

interface ExternalContext {
  source: 'transcript' | 'screen';
  text: string;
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
  private activeKind: AppKind = 'other';
  private activeMaxWords = 8;
  private activeExternal: ExternalContext | undefined;
  private keepRemainderUntil = 0;
  private zeroDebounceNext = false;

  private lastRequestBefore = '';
  private lastRequestAt = 0;
  private lastDropBefore = '';
  private lastDropAt = 0;

  private lastPainted = '';
  private pendingPaintText = '';
  private pendingPaintCtx: HelperContext | null = null;
  private pendingPaintTimer: NodeJS.Timeout | null = null;
  private requestStartedAt = 0;
  private firstPaintMs: number | null = null;

  private readonly emojiSearch = new EmojiSearch();

  // Adaptive precision: rolling acceptance per app, in memory only.
  private precisionStats = new Map<string, { shown: number; accepted: number }>();
  private backoffUntil = new Map<string, number>();
  private readonly backoffMs = 10 * 60 * 1000;

  // Versioned LRU: hash(PROMPT_VERSION | GUARD_VERSION | bundleId | kind | length |
  // external | personal | last 300 chars) -> suggestion, or a negative tombstone.
  private cache = new Map<string, CacheEntry>();
  private readonly maxCacheEntries = 100;
  private readonly negativeTtlMs = 5 * 60 * 1000;

  // In-memory only screen/transcript cache (never persisted to disk)
  private screenContextCache = new Map<string, string>();
  private transcriptCache = new Map<string, string>();
  private readonly maxScreenCacheEntries = 10;
  private readonly maxTranscriptCacheEntries = 4;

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
    const maxWords = effectiveWordBudget(effectiveLength, appDecision.kind);

    this.activeKind = appDecision.kind;
    this.activeMaxWords = maxWords;
    this.activeExternal = this.externalContextFor(effectiveCtx, settings);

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

    // From here on the caret context is authoritative, even if the gates reject it:
    // Option+Tab must still be able to ask for a suggestion explicitly.
    const previousBefore = this.activeBefore;
    this.activeCtx = effectiveCtx;
    this.activeBefore = effectiveCtx.before;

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

    // 1. Right after a partial Tab accept, keep the remainder and move to new caret
    if (this.activeSuggestion && Date.now() < this.keepRemainderUntil) {
      this.state = 'SHOWING';
      this.showSuggestion(effectiveCtx, this.activeSuggestion);
      return;
    }
    this.keepRemainderUntil = 0;

    // 2. Type-through: if the user typed characters matching the prefix of the
    //    suggestion, shrink in place instead of asking the model again.
    const keepingRemainder = Boolean(this.activeSuggestion) && this.state === 'SHOWING';
    if (this.state === 'SHOWING' && this.activeSuggestion) {
      const remaining = matchTypeThrough(
        previousBefore,
        effectiveCtx.before,
        this.activeSuggestion,
      );
      if (remaining !== null) {
        if (remaining.length > 0) {
          this.activeSuggestion = remaining;
          this.showSuggestion(effectiveCtx, remaining);
          return;
        }
        this.dismiss('none');
        return;
      }
      // Edited, deleted or navigated away vs. typing over the suggestion: only the
      // latter is a true rejection signal for the acceptance metric.
      const appended =
        effectiveCtx.before.startsWith(previousBefore) &&
        effectiveCtx.before.length > previousBefore.length;
      this.eventsRepo.log({
        bundleId: effectiveCtx.bundleId,
        engine: this.engine.id,
        type: appended ? 'typed_over' : 'cancelled_by_edit',
      });
    }

    const gate = shouldSuggest(effectiveCtx, settings, appDecision, {
      lastRequestBefore: this.lastRequestBefore,
      lastRequestAt: this.lastRequestAt,
      lastDropBefore: this.lastDropBefore,
      lastDropAt: this.lastDropAt,
      manual: manualTrigger,
      typingThrough: keepingRemainder,
    });
    if (!gate.pass) {
      this.dismiss('none');
      return;
    }

    // 3. Typo correction pill takes priority over normal completion
    if (settings.typoFix && effectiveCtx.typo) {
      const typoKey = `${effectiveCtx.bundleId}:${effectiveCtx.typo.word}:${effectiveCtx.before.slice(-30)}`;
      if (typoKey !== this.dismissedTypoKey) {
        this.cancelInFlight();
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

    // Adaptive precision: after a stretch of unused suggestions in this app, only
    // mid-word completions survive for ten minutes.
    if (
      settings.adaptivePrecision &&
      this.precisionBackoff(effectiveCtx.bundleId) &&
      partialWord.length < 3
    ) {
      this.dismiss('none');
      return;
    }

    // Battery on-request-only gate: arm Option+Tab trigger and wait for manualTrigger
    if (batteryOnRequestOnly && !manualTrigger) {
      this.cancelInFlight();
      this.state = 'IDLE';
      this.helper.arm({ trigger: true, digits: alternatives.length });
      if (alternatives.length > 0) {
        this.renderAlternatives(effectiveCtx);
      } else {
        this.onOverlay({ hidden: true });
      }
      return;
    }

    // 4. Check the versioned cache (tombstones included) before asking the model
    const cacheKey = this.makeCacheKey(
      effectiveCtx.before,
      effectiveCtx.bundleId,
      appDecision.kind,
      effectiveLength,
      this.activeExternal,
      settings,
    );
    const cached = this.cache.get(cacheKey);
    if (cached) {
      const expiredTombstone = cached.text === null && Date.now() - cached.at > this.negativeTtlMs;
      // An explicit trigger always gets a fresh attempt, even inside the tombstone window.
      if (expiredTombstone || (cached.text === null && manualTrigger)) {
        this.cache.delete(cacheKey);
      } else {
        this.cancelInFlight();
        this.lastRequestBefore = effectiveCtx.before;
        this.lastRequestAt = Date.now();
        if (cached.text === null) {
          this.markDropped(effectiveCtx.before);
          this.dismiss('none');
          return;
        }
        const reason = assessFinal(cached.text, this.assessmentFor(effectiveCtx, settings));
        if (reason) {
          this.cache.delete(cacheKey);
          this.markDropped(effectiveCtx.before);
          this.dismiss('none');
          return;
        }
        this.activeSuggestion = cached.text;
        this.state = 'SHOWING';
        this.showSuggestion(effectiveCtx, cached.text);
        this.noteShown(effectiveCtx.bundleId);
        return;
      }
    }

    // 5. Show mid-word alternatives immediately while waiting for the model
    if (alternatives.length > 0) {
      this.renderAlternatives(effectiveCtx);
    }

    // 6. Schedule debounced model request
    this.cancelInFlight();
    this.state = 'DEBOUNCING';
    this.lastRequestBefore = effectiveCtx.before;
    this.lastRequestAt = Date.now();

    const backoff = settings.adaptivePrecision && this.precisionBackoff(effectiveCtx.bundleId);
    const delay =
      manualTrigger || this.zeroDebounceNext
        ? 0
        : Math.max(0, Math.round(settings.debounceMs * (backoff ? 2 : 1)));
    this.zeroDebounceNext = false;
    this.debounceTimer = setTimeout(() => {
      this.debounceTimer = null;
      void this.requestSuggestion({
        ctx: effectiveCtx,
        settings,
        effectiveLength,
        appKind: appDecision.kind,
        maxWords,
        cacheKey,
        external: this.activeExternal,
      });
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

    this.storeCapped(
      this.screenContextCache,
      `${msg.bundleId}|${msg.windowTitle}`,
      sanitized.slice(0, 800),
      this.maxScreenCacheEntries,
    );
  }

  /**
   * Opt-in chat/mail transcript from the helper (AX read, RAM only). Kept separate from
   * the OCR cache so a stale transcript can never leak into a different thread.
   */
  handleTranscript(msg: {
    bundleId: string;
    windowTitle: string;
    elementId: number;
    text: string;
  }): void {
    const settings = this.settingsRepo.getAll();
    if (!settings.chatContext) return;
    if (PASSWORD_MANAGER_BUNDLE_IDS.has(msg.bundleId)) return;

    const sanitized = sanitizeWritingSegment(msg.text, msg.bundleId);
    if (!sanitized) return;

    // Replace any previous transcript for this window/element rather than piling up.
    this.transcriptCache.delete(`${msg.bundleId}|${msg.elementId}`);
    this.transcriptCache.delete(`${msg.bundleId}|${msg.windowTitle}`);
    this.storeCapped(
      this.transcriptCache,
      `${msg.bundleId}|${msg.windowTitle}`,
      sanitized.slice(0, 600),
      this.maxTranscriptCacheEntries,
    );
    this.transcriptCache.set(
      `${msg.bundleId}|${msg.elementId}`,
      this.transcriptCache.get(`${msg.bundleId}|${msg.windowTitle}`) ?? sanitized.slice(0, 600),
    );
  }

  clearScreenContext(): void {
    this.screenContextCache.clear();
    this.transcriptCache.clear();
  }

  /** Drop cached suggestions after a settings or prompt change. */
  clearCache(): void {
    this.cache.clear();
    this.precisionStats.clear();
    this.backoffUntil.clear();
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
      this.noteAccepted(ctx.bundleId);
      this.keepRemainderUntil = 0;
      // A finished chat message should not immediately grow a new ghost.
      this.zeroDebounceNext = this.activeKind !== 'chat';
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
      this.noteAccepted(ctx.bundleId);
      this.helper.send({ c: 'insert', text: head, back: 0 });
      if (rest.length > 0) {
        const reason = assessFinal(rest, this.assessmentFor(ctx, settings));
        if (reason) {
          this.eventsRepo.log({
            bundleId: ctx.bundleId,
            engine: this.engine.id,
            type: 'dropped',
            reason,
          });
          this.keepRemainderUntil = 0;
          this.zeroDebounceNext = this.activeKind !== 'chat';
          this.dismiss('none');
          return;
        }
        this.activeSuggestion = rest;
        this.activeAlternatives = [];
        this.keepRemainderUntil = Date.now() + 600;
        this.showSuggestion(ctx, rest);
      } else {
        this.keepRemainderUntil = 0;
        this.zeroDebounceNext = this.activeKind !== 'chat';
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
    this.lastPainted = '';
    this.clearPendingPaint();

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

  private renderAlternatives(ctx: HelperContext): void {
    const settings = this.settingsRepo.getAll();
    const keepTrigger = Boolean(this.options.isOnBattery?.() && settings.battery.onRequestOnly);
    this.onOverlay({
      hidden: false,
      mode: 'ghost',
      text: '',
      alternatives: this.activeAlternatives,
      caret: ctx.caret,
      field: ctx.field,
      font: ctx.font,
      ghostColor: settings.ghostColor,
    });
    this.helper.arm({
      digits: this.activeAlternatives.length,
      esc: true,
      trigger: keepTrigger,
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
    this.clearPendingPaint();
  }

  private clearPendingPaint(): void {
    if (this.pendingPaintTimer) {
      clearTimeout(this.pendingPaintTimer);
      this.pendingPaintTimer = null;
    }
    this.pendingPaintText = '';
    this.pendingPaintCtx = null;
  }

  private externalContextFor(
    ctx: HelperContext,
    settings: AppSettings,
  ): ExternalContext | undefined {
    const transcriptUseful = this.activeKind === 'chat' || this.activeKind === 'mail';
    if (settings.chatContext && transcriptUseful) {
      const transcript =
        this.transcriptCache.get(`${ctx.bundleId}|${ctx.elementId}`) ??
        this.transcriptCache.get(`${ctx.bundleId}|${ctx.windowTitle ?? ''}`);
      if (transcript) {
        // Some apps expose the composer inside the message list. Never let the draft
        // leak into "history": it would both confuse the prompt and trip the echo guard.
        const draft = ctx.before.trim();
        let text = transcript;
        if (draft.length >= 20) {
          text = text.split(draft).join(' ').replace(/\s+/g, ' ').trim();
        }
        if (text) return { source: 'transcript', text };
      }
    }
    if (settings.screenContext) {
      const screen = this.screenContextCache.get(`${ctx.bundleId}|${ctx.windowTitle ?? ''}`);
      if (screen) {
        // The composer is part of the window: never let the draft masquerade as history.
        const draft = ctx.before.trim();
        let text = screen;
        if (draft.length >= 20) {
          text = text.split(draft).join(' ').replace(/\s+/g, ' ').trim();
        }
        if (text) return { source: 'screen', text };
      }
    }
    return undefined;
  }

  private assessmentFor(ctx: HelperContext, settings: AppSettings): AssessmentInput {
    const external = this.activeExternal ?? this.externalContextFor(ctx, settings);
    return {
      before: ctx.before,
      after: ctx.after,
      externalText: external?.text,
      windowTitle: ctx.windowTitle,
      kind: this.activeKind,
      maxWords: this.activeMaxWords,
    };
  }

  private async requestSuggestion(args: {
    ctx: HelperContext;
    settings: AppSettings;
    effectiveLength: SuggestionLength;
    appKind: AppKind;
    maxWords: number;
    cacheKey: string;
    external?: ExternalContext;
  }): Promise<void> {
    const { ctx, settings, effectiveLength, appKind, maxWords, cacheKey, external } = args;
    const controller = new AbortController();
    this.abortController = controller;
    this.state = 'REQUESTING';
    this.requestStartedAt = Date.now();
    this.firstPaintMs = null;
    this.lastPainted = '';
    this.clearPendingPaint();

    const appName = this.helper.status.activeApp.name || ctx.bundleId;
    const vocab = this.options.recorder
      ? this.options.recorder.trustedTerms(12)
      : (this.options.vocabRepo?.getTopActiveTerms(12) ?? []);
    const styleSamples =
      settings.learn && this.options.recorder
        ? this.options.recorder.recentSamplesFor(appKind, 2)
        : [];

    const context = buildSuggestionContext({
      before: ctx.before,
      after: ctx.after,
      appName,
      kind: appKind,
      windowTitle: ctx.windowTitle,
      hint: ctx.desc,
      external,
      styleSamples,
      vocabTerms: vocab,
    });

    const assessment: AssessmentInput = {
      before: ctx.before,
      after: ctx.after,
      externalText: external?.text,
      windowTitle: ctx.windowTitle,
      kind: appKind,
      maxWords,
    };

    const req: CompletionRequest = {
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
        samples: styleSamples,
        aboutMe: settings.aboutMe,
      },
      screenContext: external?.source === 'screen' ? external.text : undefined,
      context,
    };

    try {
      const result = await this.engine.complete(req, controller.signal, (partialRaw) => {
        if (controller.signal.aborted) return;
        const cleaned = postProcessSuggestion(partialRaw, ctx.before, effectiveLength, maxWords);
        if (!cleaned) return;
        if (!isStreamPaintable(cleaned, assessment)) return;

        this.pendingPaintText = cleaned;
        this.pendingPaintCtx = ctx;
        const elapsed = Date.now() - this.requestStartedAt;
        if (this.shouldPaintNow(cleaned, elapsed)) {
          this.paint(cleaned, ctx);
        } else {
          this.schedulePaint(elapsed);
        }
      });

      if (controller.signal.aborted) return;
      this.clearPendingPaint();

      const finalText = postProcessSuggestion(result.text, ctx.before, effectiveLength, maxWords);
      const dropReason: DropReason | null =
        isSkipSentinel(result.text) || !finalText.trim()
          ? 'model-skip'
          : assessFinal(finalText, assessment);

      if (dropReason) {
        this.recordDrop(dropReason, cacheKey, ctx, result.engine, result.latencyMs);
        this.hideAfterDrop(ctx);
        return;
      }

      // Optional risk-gated second opinion. Off by default, 400 ms budget, silence on doubt.
      if (
        settings.verifySuggestions &&
        this.engine.verify &&
        this.needsVerification(appKind, ctx.before, finalText)
      ) {
        const verified = await this.verifyWithBudget(req, finalText, controller.signal);
        if (controller.signal.aborted) return;
        if (!verified) {
          this.recordDrop('verify-reject', cacheKey, ctx, result.engine, result.latencyMs);
          this.hideAfterDrop(ctx);
          return;
        }
      }

      this.putCache(cacheKey, finalText);
      // A completed suggestion is always paintable, even when it is a single word.
      this.paint(finalText, ctx);
      this.noteShown(ctx.bundleId);
      this.eventsRepo.log({
        bundleId: ctx.bundleId,
        engine: result.engine,
        type: 'shown',
        latencyMs: result.latencyMs,
        ttftMs: this.firstPaintMs ?? result.ttftMs,
      });
    } catch (err) {
      if (controller.signal.aborted) return;
      console.error('[SuggestionEngine] completion error:', err);
      this.clearPendingPaint();
      if (this.activeAlternatives.length === 0) {
        this.dismiss('none');
      }
    } finally {
      if (this.abortController === controller) {
        this.abortController = null;
      }
    }
  }

  private shouldPaintNow(text: string, elapsedMs: number): boolean {
    const trimmed = text.trim();
    if (countWords(trimmed) >= 2) return true;
    if (/[,.;:!?…]\s*$/.test(trimmed)) return true;
    return elapsedMs >= 300;
  }

  private schedulePaint(elapsedMs: number): void {
    if (this.pendingPaintTimer) return;
    const delay = Math.max(0, 300 - elapsedMs);
    this.pendingPaintTimer = setTimeout(() => {
      this.pendingPaintTimer = null;
      const text = this.pendingPaintText;
      const ctx = this.pendingPaintCtx;
      if (!text || !ctx) return;
      if (this.abortController?.signal.aborted) return;
      this.paint(text, ctx);
    }, delay);
  }

  private paint(text: string, ctx: HelperContext): void {
    if (!text || text === this.lastPainted) return;
    this.lastPainted = text;
    if (this.firstPaintMs === null) {
      this.firstPaintMs = Date.now() - this.requestStartedAt;
    }
    this.activeSuggestion = text;
    this.state = 'SHOWING';
    this.showSuggestion(ctx, text);
  }

  private recordDrop(
    reason: DropReason,
    cacheKey: string,
    ctx: HelperContext,
    engineId: string,
    latencyMs?: number,
  ): void {
    this.eventsRepo.log({
      bundleId: ctx.bundleId,
      engine: engineId,
      type: 'dropped',
      reason,
      latencyMs,
    });
    this.putCache(cacheKey, null);
    this.markDropped(ctx.before);
  }

  private markDropped(before: string): void {
    this.lastDropBefore = before;
    this.lastDropAt = Date.now();
  }

  private needsVerification(kind: AppKind, before: string, candidate: string): boolean {
    if (countWords(candidate.trim()) > 6) return true;
    return kind === 'chat' && /[?!]\s*$/.test(before);
  }

  private async verifyWithBudget(
    req: CompletionRequest,
    candidate: string,
    parentSignal: AbortSignal,
  ): Promise<boolean> {
    const verify = this.engine.verify;
    if (!verify) return true;

    const controller = new AbortController();
    const onParentAbort = () => controller.abort();
    parentSignal.addEventListener('abort', onParentAbort, { once: true });
    const timer = setTimeout(() => controller.abort(), 400);
    try {
      return await verify.call(this.engine, req, candidate, controller.signal);
    } catch {
      return false;
    } finally {
      clearTimeout(timer);
      parentSignal.removeEventListener('abort', onParentAbort);
    }
  }

  private noteShown(bundleId: string): void {
    if (!bundleId) return;
    const stats = this.precisionStats.get(bundleId) ?? { shown: 0, accepted: 0 };
    stats.shown += 1;
    this.precisionStats.set(bundleId, stats);

    if (stats.shown < 8) return;
    const settings = this.settingsRepo.getAll();
    if (settings.adaptivePrecision && stats.accepted / stats.shown < 0.25) {
      this.backoffUntil.set(bundleId, Date.now() + this.backoffMs);
    }
    stats.shown = 0;
    stats.accepted = 0;
  }

  private noteAccepted(bundleId: string): void {
    const stats = this.precisionStats.get(bundleId);
    if (stats) stats.accepted += 1;
  }

  private precisionBackoff(bundleId: string): boolean {
    const until = this.backoffUntil.get(bundleId);
    if (!until) return false;
    if (Date.now() >= until) {
      this.backoffUntil.delete(bundleId);
      return false;
    }
    return true;
  }

  private hideAfterDrop(ctx: HelperContext): void {
    this.activeSuggestion = '';
    if (this.activeAlternatives.length > 0) {
      this.state = 'IDLE';
      this.renderAlternatives(ctx);
      return;
    }
    this.dismiss('none');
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
    kind: AppKind,
    length: string,
    external: ExternalContext | undefined,
    settings: AppSettings,
  ): string {
    const externalHash = external ? this.shortHash(external.text) : '';
    const personalHash = this.shortHash(`${settings.aboutMe}|${settings.learn}`);
    return crypto
      .createHash('sha1')
      .update(
        `${PROMPT_VERSION}|${GUARD_VERSION}|${bundleId}|${kind}|${length}|${externalHash}|${personalHash}|${before.slice(-300)}`,
      )
      .digest('hex');
  }

  private shortHash(text: string): string {
    return crypto.createHash('sha1').update(text).digest('hex').slice(0, 12);
  }

  private putCache(key: string, text: string | null): void {
    if (this.cache.has(key)) {
      this.cache.delete(key);
    } else if (this.cache.size >= this.maxCacheEntries) {
      const oldestKey = this.cache.keys().next().value;
      if (oldestKey) this.cache.delete(oldestKey);
    }
    this.cache.set(key, { text, at: Date.now() });
  }

  private storeCapped(
    map: Map<string, string>,
    key: string,
    value: string,
    maxEntries: number,
  ): void {
    if (map.has(key)) {
      map.delete(key);
    } else if (map.size >= maxEntries) {
      const oldest = map.keys().next().value;
      if (oldest) map.delete(oldest);
    }
    map.set(key, value);
  }
}
