import { describe, expect, it } from 'vitest';
import { DEFAULT_SETTINGS } from '../src/main/db/repos/settings';
import type { HelperContext } from '../src/main/helper/types';
import { matchTypeThrough, splitNextWord } from '../src/main/suggest/accept';
import { shouldSuggest } from '../src/main/suggest/gates';
import { postProcessSuggestion } from '../src/main/suggest/postprocess';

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

describe('shouldSuggest gates', () => {
  it('passes for normal editable field with text before caret', () => {
    const res = shouldSuggest(makeCtx(), DEFAULT_SETTINGS, {
      allowed: true,
      kind: 'notes',
      recordAllowed: true,
    });
    expect(res.pass).toBe(true);
  });

  it('blocks secure fields', () => {
    const res = shouldSuggest(makeCtx({ role: 'AXSecureTextField' }), DEFAULT_SETTINGS, {
      allowed: true,
      kind: 'notes',
      recordAllowed: true,
    });
    expect(res.pass).toBe(false);
  });

  it('blocks when text exists after caret on the same line', () => {
    const res = shouldSuggest(makeCtx({ after: ' rest of line' }), DEFAULT_SETTINGS, {
      allowed: true,
      kind: 'notes',
      recordAllowed: true,
    });
    expect(res.pass).toBe(false);
  });

  it('allows when text after caret is on the next line', () => {
    const res = shouldSuggest(makeCtx({ after: '\nnext line' }), DEFAULT_SETTINGS, {
      allowed: true,
      kind: 'notes',
      recordAllowed: true,
    });
    expect(res.pass).toBe(true);
  });

  it('blocks right after sentence punctuation without trailing space', () => {
    const res = shouldSuggest(makeCtx({ before: 'Sounds good.' }), DEFAULT_SETTINGS, {
      allowed: true,
      kind: 'notes',
      recordAllowed: true,
    });
    expect(res.pass).toBe(false);
  });
});

describe('postProcessSuggestion', () => {
  it('strips quotes, newlines, and prefix echoes', () => {
    const out = postProcessSuggestion(
      '"the updated deck\nsecond line"',
      'Thanks for the',
      'medium',
    );
    expect(out).toBe(' updated deck');
  });

  it('avoids double spaces when before ends with whitespace', () => {
    const out = postProcessSuggestion('   updated report today', 'Please send the ', 'short');
    expect(out).toBe('updated report today');
  });

  it('cuts to short word budget', () => {
    const out = postProcessSuggestion('one two three four five', 'Hello ', 'short');
    expect(out).toBe('one two three');
  });

  it('drops 3-word repetitions', () => {
    const out = postProcessSuggestion('thanks for the update', 'Hey, thanks for the ', 'medium');
    expect(out).toBe('');
  });

  it('capitalizes first letter after a full stop, exclamation, or question mark', () => {
    expect(postProcessSuggestion('it helps us grow', 'Used with purpose. ', 'medium')).toBe(
      'It helps us grow',
    );
    expect(postProcessSuggestion('great idea', 'Really? ', 'short')).toBe('Great idea');
    expect(postProcessSuggestion('let us ship it', 'Done! ', 'medium')).toBe('Let us ship it');
  });

  it('drops duplicate last word like commit -> commit and trims echoed last word', () => {
    expect(postProcessSuggestion('commit', 'commit', 'medium')).toBe('');
    expect(postProcessSuggestion(' commit', 'commit', 'medium')).toBe('');
    expect(postProcessSuggestion('commit now', 'commit', 'medium')).toBe(' now');
    expect(postProcessSuggestion(' commit now', 'commit', 'medium')).toBe(' now');
    expect(postProcessSuggestion('commit the changes', 'comm', 'medium')).toBe('it the changes');
  });

  it('preserves smart leading space after a completed word without breaking mid-word suffixes', () => {
    expect(
      postProcessSuggestion(' of the entire display', 'reaches the top of the screen', 'medium'),
    ).toBe(' of the entire display');
    expect(
      postProcessSuggestion('of the entire display', 'reaches the top of the screen', 'medium'),
    ).toBe(' of the entire display');
    expect(postProcessSuggestion('ing over the slides', 'Thanks for send', 'medium')).toBe(
      'ing over the slides',
    );
  });

  it('strips block-cursor artifacts like ▌ anywhere in model output', () => {
    expect(postProcessSuggestion('▌ is what I need', 'So, here ', 'medium')).toBe('is what I need');
    expect(postProcessSuggestion(' ▌is what I need', 'So, here', 'medium')).toBe(' is what I need');
    expect(postProcessSuggestion('is what I need ▌', 'So, here ', 'medium')).toBe('is what I need');
    expect(postProcessSuggestion('▌', 'So, here ', 'medium')).toBe('');
  });
});

describe('accept & type-through', () => {
  it('splits next word preserving leading space', () => {
    expect(splitNextWord(' hello world')).toEqual({ head: ' hello', rest: ' world' });
    expect(splitNextWord(' world')).toEqual({ head: ' world', rest: '' });
  });

  it('shrinks suggestion on matching type-through', () => {
    expect(matchTypeThrough('Thanks for', 'Thanks for the', ' the update')).toBe(' update');
    expect(matchTypeThrough('Thanks for', 'Thanks for a', ' the update')).toBeNull();
  });
});
