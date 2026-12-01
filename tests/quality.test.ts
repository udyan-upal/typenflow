import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import type { AppKind } from '../src/main/db/repos/appRules';
import { DEFAULT_SETTINGS } from '../src/main/db/repos/settings';
import {
  buildAppleInstructions,
  buildAppleUserPrompt,
  effectiveWordBudget,
  maxTokensForWords,
  PROMPT_VERSION,
} from '../src/main/engines/prompts';
import { buildSuggestionContext } from '../src/main/context/build';
import type { HelperContext } from '../src/main/helper/types';
import { postProcessSuggestion } from '../src/main/suggest/postprocess';
import { shouldSuggest } from '../src/main/suggest/gates';
import {
  assessFinal,
  GUARD_VERSION,
  isSkipSentinel,
  isStreamPaintable,
  normalizeForMatch,
  shouldHoldBackForSkip,
} from '../src/main/suggest/quality';

interface Fixture {
  id: string;
  kind: AppKind;
  before: string;
  candidate: string;
  after?: string;
  windowTitle?: string;
  external?: string;
  expect: 'drop' | 'keep';
  reason?: string;
}

const fixtures: Fixture[] = fs
  .readFileSync(path.join(process.cwd(), 'tests', 'eval', 'fixtures.jsonl'), 'utf8')
  .split('\n')
  .filter((line) => line.trim().length > 0)
  .map((line) => JSON.parse(line) as Fixture);

function runPipeline(fixture: Fixture): { text: string; reason: string | null } {
  const maxWords = effectiveWordBudget('medium', fixture.kind);
  const text = postProcessSuggestion(fixture.candidate, fixture.before, 'medium', maxWords);
  const reason = text
    ? assessFinal(text, {
        before: fixture.before,
        after: fixture.after ?? '',
        externalText: fixture.external,
        windowTitle: fixture.windowTitle,
        kind: fixture.kind,
        maxWords,
      })
    : 'model-skip';
  return { text, reason };
}

describe('golden fixture corpus', () => {
  it('covers at least 40 cases and both outcomes', () => {
    expect(fixtures.length).toBeGreaterThanOrEqual(40);
    expect(new Set(fixtures.map((f) => f.expect))).toEqual(new Set(['drop', 'keep']));
    expect(fixtures.filter((f) => f.kind === 'chat').length).toBeGreaterThanOrEqual(8);
    expect(fixtures.filter((f) => f.expect === 'drop').length).toBeGreaterThanOrEqual(15);
  });

  for (const fixture of fixtures) {
    it(`${fixture.expect}s: ${fixture.id}`, () => {
      const { text, reason } = runPipeline(fixture);
      if (fixture.expect === 'keep') {
        expect(reason).toBeNull();
        expect(text.trim().length).toBeGreaterThan(0);
      } else {
        expect(reason).not.toBeNull();
        if (fixture.reason) expect(reason).toBe(fixture.reason);
      }
    });
  }
});

function makeCtx(overrides: Partial<HelperContext> = {}): HelperContext {
  return {
    t: 'ctx',
    seq: 1,
    bundleId: 'com.apple.Notes',
    role: 'AXTextArea',
    subrole: '',
    desc: '',
    elementId: 1,
    before: 'Thanks for sending over the',
    after: '',
    selLen: 0,
    caret: { x: 100, y: 100, w: 1, h: 16 },
    wordCompletions: [],
    ...overrides,
  };
}

const allowedDecision = { allowed: true, kind: 'notes' as AppKind, recordAllowed: true };

describe('quality guard primitives', () => {
  it('normalizes case, quotes and spacing for comparison', () => {
    expect(normalizeForMatch('  Of  DATA “opensourced”. ')).toBe('of data opensourced');
    expect(normalizeForMatch('NVIDIA, Inc.')).toBe('nvidia inc');
  });

  it('recognizes the skip sentinel tolerantly', () => {
    expect(isSkipSentinel('<skip>')).toBe(true);
    expect(isSkipSentinel(' SKIP ')).toBe(true);
    expect(isSkipSentinel('n/a')).toBe(true);
    expect(isSkipSentinel('skip the intro')).toBe(false);
  });

  it('holds streaming output back while it could still become a sentinel', () => {
    expect(shouldHoldBackForSkip('<sk')).toBe(true);
    expect(shouldHoldBackForSkip('<skip')).toBe(true);
    expect(shouldHoldBackForSkip('skip')).toBe(true);
    expect(shouldHoldBackForSkip('so we')).toBe(false);
  });

  it('blocks an echoing partial during streaming but allows a clean one', () => {
    const base = {
      before: '1.32PB of data opensourced by nvidia. guess what ? ',
      after: '',
      kind: 'chat' as AppKind,
      maxWords: 4,
    };
    expect(isStreamPaintable(' of data opensourced', base)).toBe(false);
    expect(isStreamPaintable(' so we can ship', base)).toBe(true);
    expect(isStreamPaintable('<sk', base)).toBe(false);
  });

  it('reports the expected drop reasons for final candidates', () => {
    const base = {
      before: 'Let me check the deploy logs now',
      after: '',
      kind: 'notes' as AppKind,
      maxWords: 8,
    };
    expect(assessFinal(' the deploy logs are clean', base)).toBe('echo-context');
    expect(assessFinal(' logs logs', { ...base, before: 'deploy ' })).toBe('duplicate-word');
    expect(assessFinal(', then ship', base)).toBe('starts-with-punctuation');
    expect(assessFinal(' d', { ...base, before: 'the ' })).toBe('ends-mid-word');
    expect(assessFinal(' https://nvidia.com', base)).toBe('low-information');
    expect(assessFinal(' one two three four five', { ...base, maxWords: 3 })).toBe('too-long');
    expect(assessFinal(' so we can ship', base)).toBeNull();
  });
});

describe('postprocess echo repair', () => {
  it('repairs a case-insensitive repeat of the last word', () => {
    expect(postProcessSuggestion('Commit now', 'commit', 'medium')).toBe(' now');
    expect(postProcessSuggestion('THE updated deck', 'Thanks for the', 'medium')).toBe(
      ' updated deck',
    );
  });

  it('still repairs partial-word echoes at the caret', () => {
    expect(postProcessSuggestion('commit the changes', 'comm', 'medium')).toBe('it the changes');
  });

  it('keeps a genuine standalone continuation after a completed word', () => {
    expect(postProcessSuggestion('of the entire display', 'reaches the screen', 'medium')).toBe(
      ' of the entire display',
    );
  });

  it('respects the kind word cap when one is provided', () => {
    expect(postProcessSuggestion('one two three four five', 'Hello ', 'medium', 4)).toBe(
      'one two three four',
    );
  });
});

describe('precision gates', () => {
  it('blocks search fields by subrole and by description', () => {
    expect(
      shouldSuggest(makeCtx({ subrole: 'AXSearchField' }), DEFAULT_SETTINGS, allowedDecision)
        .reason,
    ).toBe('search-field');
    expect(
      shouldSuggest(
        makeCtx({ role: 'AXTextField', desc: 'Search or enter address' }),
        DEFAULT_SETTINGS,
        allowedDecision,
      ).reason,
    ).toBe('search-or-url-field');
  });

  it('blocks URL and email tails', () => {
    expect(
      shouldSuggest(makeCtx({ before: 'open https://gith' }), DEFAULT_SETTINGS, allowedDecision)
        .reason,
    ).toBe('url-or-email');
    expect(
      shouldSuggest(makeCtx({ before: 'mail me at upal@exa' }), DEFAULT_SETTINGS, allowedDecision)
        .reason,
    ).toBe('url-or-email');
  });

  it('blocks a mid-word partial shorter than three letters unless alternatives exist', () => {
    const ctx = makeCtx({ before: 'Please check th' });
    expect(shouldSuggest(ctx, DEFAULT_SETTINGS, allowedDecision).reason).toBe('short-partial-word');
    expect(
      shouldSuggest(
        { ...ctx, wordCompletions: ['there'] },
        { ...DEFAULT_SETTINGS, alternatives: true },
        allowedDecision,
      ).pass,
    ).toBe(true);
    // Alternatives enabled but the spellchecker has nothing: still blocked.
    expect(
      shouldSuggest(ctx, { ...DEFAULT_SETTINGS, alternatives: true }, allowedDecision).pass,
    ).toBe(false);
  });

  it('blocks repainting for a punctuation-only change but allows a new word boundary', () => {
    const spaced = makeCtx({ before: 'hey guy, did you check the ' });
    expect(
      shouldSuggest(spaced, DEFAULT_SETTINGS, allowedDecision, {
        lastRequestBefore: 'hey guy, did you check the',
      }).pass,
    ).toBe(true);

    const punct = makeCtx({ before: 'so,' });
    expect(
      shouldSuggest(punct, DEFAULT_SETTINGS, allowedDecision, { lastRequestBefore: 'so' }).reason,
    ).toBe('no-new-info');
  });

  it('blocks a duplicate request right after a drop, but not later', () => {
    const ctx = makeCtx({ before: 'guess what ? ' });
    expect(
      shouldSuggest(ctx, DEFAULT_SETTINGS, allowedDecision, {
        lastDropBefore: 'guess what ? ',
        lastDropAt: 1000,
        now: 1500,
      }).reason,
    ).toBe('recent-drop-jitter');
    expect(
      shouldSuggest(ctx, DEFAULT_SETTINGS, allowedDecision, {
        lastDropBefore: 'guess what ? ',
        lastDropAt: 1000,
        now: 5000,
      }).pass,
    ).toBe(true);
  });

  it('lets an explicit trigger bypass the soft precision gates', () => {
    const ctx = makeCtx({ before: 'Please check th' });
    expect(shouldSuggest(ctx, DEFAULT_SETTINGS, allowedDecision, { manual: true }).pass).toBe(true);
  });
});

describe('prompt assembly', () => {
  const request = {
    before: 'that build is finally green ',
    after: '',
    app: {
      bundleId: 'net.whatsapp.WhatsApp',
      name: 'WhatsApp',
      kind: 'chat' as AppKind,
      windowTitle: 'Emran',
    },
    partialWord: '',
    length: 'medium' as const,
    personal: { vocab: ['typenflow'], samples: [], aboutMe: '' },
    context: buildSuggestionContext({
      before: 'that build is finally green ',
      after: '',
      appName: 'WhatsApp',
      kind: 'chat',
      windowTitle: 'Emran',
      external: { source: 'transcript' as const, text: 'the release is ready' },
      vocabTerms: ['typenflow', 'typenflow'],
      styleSamples: ['ship it tonight'],
    }),
  };

  it('keeps instructions identical across app kinds so the standby session stays warm', () => {
    expect(buildAppleInstructions()).toBe(buildAppleInstructions());
    expect(buildAppleInstructions()).not.toContain('casual');
  });

  it('puts the kind policy, context blocks and stage in the user prompt', () => {
    const prompt = buildAppleUserPrompt(request);
    expect(prompt).toContain('MAX_WORDS: 4');
    expect(prompt).toContain('TONE: casual');
    expect(prompt).toContain('CONTEXT (background only; use it for names and topics');
    expect(prompt).toContain('Message history: the release is ready');
    expect(prompt).toContain('STAGE (text ending at the cursor):');
    expect(prompt).toContain('that build is finally green');
    expect(prompt).toContain('<skip>');
    expect(prompt).not.toContain('typenflow, typenflow');
  });

  it('puts a shared link in a REFERENCE block and points the task at it', () => {
    const context = buildSuggestionContext({
      before: 'hey guys, did you check the ',
      after: '',
      appName: 'Messages',
      kind: 'chat',
      external: {
        source: 'screen',
        text: 'nvidia /human-1m-100k-oss Storage Bucket huggingface.co',
      },
    });
    const prompt = buildAppleUserPrompt({
      ...request,
      before: 'hey guys, did you check the ',
      context,
    });
    expect(prompt).toContain('REFERENCE (the link or attachment the user is sharing):');
    expect(prompt).toContain('make the message about REFERENCE');
    expect(prompt).toContain('huggingface.co');
    expect(buildAppleInstructions()).toContain('REFERENCE');
  });

  it('sizes the token budget from the effective word cap', () => {
    expect(effectiveWordBudget('medium', 'chat')).toBe(4);
    expect(effectiveWordBudget('short', 'notes')).toBe(3);
    expect(effectiveWordBudget('sentence', 'mail')).toBe(6);
    expect(maxTokensForWords(4)).toBe(16);
  });

  it('versions both the prompt and the guard', () => {
    expect(PROMPT_VERSION.length).toBeGreaterThan(3);
    expect(GUARD_VERSION.length).toBeGreaterThan(1);
  });
});
