import { describe, expect, it } from 'vitest';
import {
  buildStage,
  buildSuggestionContext,
  CONTEXT_BUDGET_CHARS,
  estimateContextChars,
  extractAfterParagraph,
  extractReference,
} from '../src/main/context/build';

describe('buildStage', () => {
  it('continues the current sentence only when it is long enough', () => {
    expect(
      buildStage('We shipped the cache fix. The latency looks good now that the cache is warm'),
    ).toBe('The latency looks good now that the cache is warm');
  });

  it('pulls in the previous sentence when the current one is too short', () => {
    const stage = buildStage('We shipped the cache fix. It works');
    expect(stage).toContain('We shipped the cache fix.');
    expect(stage).toContain('It works');
  });

  it('takes the last line of a multi-line field', () => {
    expect(buildStage('- one\n- two\nNext step: ')).toBe('Next step:');
  });

  it('caps a run-on line on a word boundary', () => {
    const stage = buildStage(`${'word '.repeat(200)}tail`);
    expect(stage.length).toBeLessThanOrEqual(400);
    expect(stage.startsWith(' ')).toBe(false);
    expect(stage.endsWith('tail')).toBe(true);
  });

  it('returns empty for an empty field', () => {
    expect(buildStage('   \n ')).toBe('');
  });
});

describe('extractAfterParagraph', () => {
  it('ignores the rest of the caret line and keeps the next one', () => {
    expect(extractAfterParagraph('ignored rest\nnext line here')).toBe('next line here');
  });

  it('returns undefined when the caret is on the last line', () => {
    expect(extractAfterParagraph('')).toBeUndefined();
    expect(extractAfterParagraph('same line only')).toBeUndefined();
  });

  it('caps the paragraph length', () => {
    const after = `\n${'word '.repeat(100)}`;
    expect(extractAfterParagraph(after)?.length).toBeLessThanOrEqual(200);
  });
});

describe('extractReference', () => {
  const screen =
    'Chats Archived Photo Mukto Sunday nvidia /human-1m-100k-oss Storage Bucket huggingface.co ' +
    'nvidia/human-1m-100k-oss - Storage Bucket huggingface.co hey guys, did you check the';

  it('finds the shared link with its surrounding title', () => {
    const reference = extractReference(screen);
    expect(reference).toContain('/human-1m-100k-oss');
    expect(reference).toContain('huggingface.co');
    expect(reference?.length).toBeLessThanOrEqual(240);
  });

  it('handles full URLs and ignores text without a domain', () => {
    expect(extractReference('see https://example.com/data today')).toContain(
      'https://example.com/data',
    );
    expect(extractReference('just a normal sentence about the weather')).toBeUndefined();
    expect(extractReference(undefined)).toBeUndefined();
  });
});

describe('buildSuggestionContext', () => {
  it('dedupes vocab against the stage and the external block', () => {
    const context = buildSuggestionContext({
      before: 'I asked typenflow to keep the cache small',
      after: '',
      appName: 'Notes',
      kind: 'notes',
      vocabTerms: ['typenflow', 'cache', 'CGEventTap', 'CGEventTap'],
    });
    expect(context.vocab).toEqual(['CGEventTap']);
  });

  it('caps style samples and their length', () => {
    const context = buildSuggestionContext({
      before: 'Please ',
      after: '',
      appName: 'Mail',
      kind: 'mail',
      styleSamples: ['a'.repeat(300), 'b'.repeat(300), 'c'.repeat(300)],
    });
    expect(context.style).toHaveLength(2);
    for (const sample of context.style) expect(sample.length).toBeLessThanOrEqual(120);
  });

  it('skips style entirely when the caller passes none (learn off)', () => {
    const context = buildSuggestionContext({
      before: 'Please ',
      after: '',
      appName: 'Mail',
      kind: 'mail',
    });
    expect(context.style).toEqual([]);
    expect(context.external).toBeUndefined();
  });

  it('respects the 1200 character budget with everything maxed out', () => {
    const context = buildSuggestionContext({
      before: `${'sentence one. '.repeat(80)}final`,
      after: `\n${'after '.repeat(100)}`,
      appName: 'Application with a long name',
      kind: 'notes',
      windowTitle: 'Window title '.repeat(20),
      hint: 'Field hint '.repeat(20),
      external: { source: 'screen', text: 'visible '.repeat(300) },
      styleSamples: ['style '.repeat(60), 'more style '.repeat(60)],
      vocabTerms: Array.from({ length: 40 }, (_, i) => `term${i}${'x'.repeat(20)}`),
    });
    expect(estimateContextChars(context)).toBeLessThanOrEqual(CONTEXT_BUDGET_CHARS);
  });

  it('keeps the external block capped at 600 characters', () => {
    const context = buildSuggestionContext({
      before: 'Please ',
      after: '',
      appName: 'WhatsApp',
      kind: 'chat',
      external: { source: 'transcript', text: 'message '.repeat(400) },
    });
    expect(context.external?.text.length).toBeLessThanOrEqual(600);
  });

  it('extracts the shared link and gives it budget priority', () => {
    const context = buildSuggestionContext({
      before: 'hey guys, did you check the ',
      after: '',
      appName: 'Messages',
      kind: 'chat',
      external: {
        source: 'screen',
        text: 'nvidia /human-1m-100k-oss Storage Bucket huggingface.co '.repeat(30),
      },
    });
    expect(context.reference).toContain('huggingface.co');
    expect(estimateContextChars(context)).toBeLessThanOrEqual(CONTEXT_BUDGET_CHARS);
  });
});
