import type { AppKind } from '../db/repos/appRules';
import type { SamplesRepo } from '../db/repos/samples';
import type { SettingsRepo } from '../db/repos/settings';
import type { VocabRepo } from '../db/repos/vocab';
import type { HelperBridge } from '../helper/HelperBridge';
import type { HelperContext } from '../helper/types';
import { countWords } from '../suggest/accept';
import type { SampleCrypto } from './crypto';
import { sanitizeWritingSegment } from './Sanitizer';
import { extractVocabTerms } from './Vocab';

interface ActiveFieldSession {
  elementId: number;
  bundleId: string;
  appKind: AppKind;
  baseline: string;
  latest: string;
}

export class WritingRecorder {
  private session: ActiveFieldSession | null = null;
  private idleTimer: NodeJS.Timeout | null = null;
  private readonly idleMs = 3000;
  /** Decrypted style samples per app kind; invalidated whenever a new sample lands. */
  private samplesCache = new Map<AppKind, string[]>();
  /** Words from the user's own writing, used to vet prompt vocabulary. */
  private trustedWords: Set<string> | null = null;

  constructor(
    private readonly settingsRepo: SettingsRepo,
    private readonly samplesRepo: SamplesRepo,
    private readonly vocabRepo: VocabRepo,
    private readonly crypto: SampleCrypto,
    private readonly helper: HelperBridge,
  ) {}

  observeContext(ctx: HelperContext, appKind: AppKind, allowRecord: boolean): void {
    const settings = this.settingsRepo.getAll();
    if (!settings.learn || !allowRecord) {
      this.flush();
      return;
    }

    if (
      !this.session ||
      this.session.elementId !== ctx.elementId ||
      this.session.bundleId !== ctx.bundleId
    ) {
      this.flush();
      this.session = {
        elementId: ctx.elementId,
        bundleId: ctx.bundleId,
        appKind,
        baseline: ctx.before,
        latest: ctx.before,
      };
    } else {
      this.session.latest = ctx.before;
    }

    if (this.idleTimer) clearTimeout(this.idleTimer);
    this.idleTimer = setTimeout(() => {
      this.idleTimer = null;
      this.flush();
    }, this.idleMs);
  }

  onFocusChange(): void {
    this.flush();
  }

  flush(): void {
    if (this.idleTimer) {
      clearTimeout(this.idleTimer);
      this.idleTimer = null;
    }
    const sess = this.session;
    this.session = null;
    if (!sess) return;

    const settings = this.settingsRepo.getAll();
    if (!settings.learn) return;

    // Extract newly written segment since baseline snapshot
    let diff = '';
    if (sess.latest.length > sess.baseline.length && sess.latest.startsWith(sess.baseline)) {
      diff = sess.latest.slice(sess.baseline.length);
    } else if (sess.latest !== sess.baseline && sess.latest.length > 0) {
      diff = sess.latest.slice(-400);
    }

    if (!diff.trim()) return;

    const sanitized = sanitizeWritingSegment(diff, sess.bundleId);
    if (!sanitized) return;

    try {
      const textEnc = this.crypto.encrypt(sanitized);
      this.samplesRepo.insert({
        bundleId: sess.bundleId,
        appKind: sess.appKind,
        textEnc,
        words: countWords(sanitized),
      });

      const terms = extractVocabTerms(sanitized);
      if (terms.length > 0) {
        this.vocabRepo.upsertTerms(terms);
        this.syncIgnoreWords();
      }
      this.samplesCache.delete(sess.appKind);
      this.trustedWords = null;
    } catch (err) {
      console.error('[WritingRecorder] Failed to save sample:', err);
    }
  }

  syncIgnoreWords(): void {
    const words = this.vocabRepo.getTopActiveTerms(80);
    this.helper.send({ c: 'ignoreWords', words });
  }

  /**
   * Recent writing samples from the same app kind, used as style hints in the prompt.
   * Opt-in: returns `[]` unless "Learn from my writing" is enabled.
   */
  recentSamplesFor(kind: AppKind, limit = 2): string[] {
    if (limit <= 0) return [];
    const settings = this.settingsRepo.getAll();
    if (!settings.learn) return [];

    const cached = this.samplesCache.get(kind);
    if (cached) return cached.slice(0, limit);

    const samples: string[] = [];
    for (const row of this.samplesRepo.listRecentByKind(kind, 4)) {
      try {
        const text = this.crypto.decrypt(row.textEnc).replace(/\s+/g, ' ').trim();
        if (text) samples.push(text.slice(0, 160));
      } catch {
        // Skip rows that cannot be decrypted (e.g. after a key reset)
      }
      if (samples.length >= 4) break;
    }

    this.samplesCache.set(kind, samples);
    return samples.slice(0, limit);
  }

  /**
   * Vocabulary safe to put in the prompt: pinned terms plus learned terms that actually
   * appear in the user's own writing. Filters out OCR and UI noise, which otherwise
   * dominated the prompt after a few minutes of screen context.
   */
  trustedTerms(limit = 12): string[] {
    const pinned = this.vocabRepo.listPinned(limit);
    if (pinned.length >= limit) return pinned.slice(0, limit);
    if (!this.settingsRepo.get('learn')) return pinned;

    const words = this.getTrustedWords();
    if (words.size === 0) return pinned;

    const out = [...pinned];
    for (const term of this.vocabRepo.getTopActiveTerms(Math.max(limit * 6, 60))) {
      if (out.length >= limit) break;
      if (out.includes(term)) continue;
      if (words.has(term.toLowerCase())) out.push(term);
    }
    return out;
  }

  private getTrustedWords(): Set<string> {
    if (this.trustedWords) return this.trustedWords;

    const words = new Set<string>();
    for (const row of this.samplesRepo.listAll(40)) {
      let text = '';
      try {
        text = this.crypto.decrypt(row.textEnc);
      } catch {
        continue;
      }
      for (const word of text.toLowerCase().split(/[^\p{L}\p{N}_'-]+/u)) {
        if (word) words.add(word);
      }
    }
    this.trustedWords = words;
    return words;
  }

  pruneRetention(): number {
    const days = this.settingsRepo.get('retentionDays');
    return this.samplesRepo.pruneOlderThanDays(days);
  }

  exportData(): {
    exportedAt: string;
    vocab: ReturnType<VocabRepo['list']>;
    samples: Array<{ ts: number; bundleId: string; appKind: string; words: number; text: string }>;
  } {
    const vocab = this.vocabRepo.list(1000);
    const rawSamples = this.samplesRepo.listAll(1000);
    const samples = rawSamples.map((s) => {
      let text = '';
      try {
        text = this.crypto.decrypt(s.textEnc);
      } catch {
        text = '[decryption failed]';
      }
      return {
        ts: s.ts,
        bundleId: s.bundleId,
        appKind: s.appKind,
        words: s.words,
        text,
      };
    });
    return {
      exportedAt: new Date().toISOString(),
      vocab,
      samples,
    };
  }

  wipeAll(): void {
    this.flush();
    this.samplesRepo.wipeAll();
    this.vocabRepo.wipeAll();
    this.samplesCache.clear();
    this.trustedWords = null;
    this.syncIgnoreWords();
  }
}
