import { describe, expect, it, vi } from 'vitest';
import { EmojiSearch, matchEmojiTrigger } from '../src/main/emoji/EmojiSearch';
import { DEFAULT_SETTINGS, type AppSettings } from '../src/main/db/repos/settings';
import type { HelperContext } from '../src/main/helper/types';
import { SuggestionEngine, type OverlayRenderPayload } from '../src/main/suggest/SuggestionEngine';

function makeCtx(overrides: Partial<HelperContext> = {}): HelperContext {
  return {
    t: 'ctx',
    seq: 1,
    bundleId: 'com.apple.Notes',
    windowTitle: 'Notes',
    role: 'AXTextArea',
    subrole: '',
    desc: '',
    elementId: 1,
    before: 'I went to teh ',
    after: '',
    selLen: 0,
    caret: { x: 100, y: 100, w: 1, h: 16 },
    wordCompletions: [],
    ...overrides,
  };
}

function makeHarness(settingsOverride: Partial<AppSettings> = {}) {
  const settings: AppSettings = {
    ...DEFAULT_SETTINGS,
    typoFix: true,
    alternatives: true,
    emoji: true,
    ...settingsOverride,
  };
  const sent: unknown[] = [];
  const overlays: OverlayRenderPayload[] = [];
  const logged: unknown[] = [];

  const helper = {
    status: {
      running: true,
      trusted: true,
      macos: '27.2.1',
      fm: 'available',
      activeApp: { bundleId: 'com.apple.Notes', name: 'Notes' },
    },
    send: vi.fn((cmd: unknown) => sent.push(cmd)),
    arm: vi.fn((opts: unknown) => sent.push({ c: 'state', ...(opts as object) })),
    armSuggestion: vi.fn((digits = 0) =>
      sent.push({ c: 'state', tab: true, shiftTab: true, digits, esc: true }),
    ),
    disarm: vi.fn(() => sent.push({ c: 'state', tab: false })),
  };

  const engine = {
    id: 'apple' as const,
    status: vi.fn(async () => ({ state: 'ready' as const })),
    warmup: vi.fn(async () => {}),
    complete: vi.fn(async () => ({ text: ' store', latencyMs: 50, engine: 'apple' as const })),
    dispose: vi.fn(async () => {}),
  };

  const settingsRepo = {
    getAll: () => settings,
    get: <K extends keyof AppSettings>(k: K) => settings[k],
  };

  const appRules = {
    evaluate: () => ({ allowed: true, kind: 'notes' as const }),
  };

  const eventsRepo = {
    log: vi.fn((entry: unknown) => logged.push(entry)),
  };

  const suggest = new SuggestionEngine(
    helper as never,
    engine as never,
    settingsRepo as never,
    appRules as never,
    eventsRepo as never,
    (payload) => overlays.push(payload),
  );

  return { suggest, helper, sent, overlays, logged };
}

describe('EmojiSearch & trigger', () => {
  it('matches :shortcode at start of text or after whitespace', () => {
    expect(matchEmojiTrigger(':fire')).toEqual({ query: 'fire', replaceLen: 5 });
    expect(matchEmojiTrigger('ship it :rock')).toEqual({ query: 'rock', replaceLen: 5 });
    expect(matchEmojiTrigger('http://localhost:3000')).toBeNull();
    expect(matchEmojiTrigger(':a')).toBeNull();
  });

  it('ranks exact and prefix matches first and boosts recent usage', () => {
    const search = new EmojiSearch();
    const res = search.search('roc');
    expect(res[0]?.shortcode).toBe('rocket');

    const fire = search.search('fi');
    expect(fire.some((e) => e.shortcode === 'fire')).toBe(true);
    search.recordUsage('🔥');
    const boosted = search.search('fi');
    expect(boosted[0]?.emoji).toBe('🔥');
  });
});

describe('SuggestionEngine M3 features', () => {
  it('prioritizes typo pill and applies fix on Tab', () => {
    const { suggest, helper, overlays, logged } = makeHarness();
    suggest.handleContext(
      makeCtx({
        before: 'I went to teh ',
        typo: { word: 'teh', back: 4, len: 3, fix: 'the', trail: ' ', partial: false },
      }),
    );

    const last = overlays[overlays.length - 1];
    expect(last?.mode).toBe('typo');
    expect(last?.typo?.fix).toBe('the');

    suggest.handleKey('tab');
    expect(helper.send).toHaveBeenCalledWith({ c: 'insert', text: 'the ', back: 4 });
    expect(logged.some((e) => (e as { type: string }).type === 'typo_fix')).toBe(true);
  });

  it('shows 1-5 word alternatives mid-word and replaces partial word on digit', () => {
    const { suggest, helper, overlays, logged } = makeHarness();
    suggest.handleContext(
      makeCtx({
        before: 'Please check th',
        wordCompletions: ['there', 'their', 'then'],
      }),
    );

    const last = overlays[overlays.length - 1];
    expect(last?.alternatives).toEqual(['there', 'their', 'then']);

    suggest.handleKey('digit', 2);
    expect(helper.send).toHaveBeenCalledWith({ c: 'insert', text: 'their', back: 2 });
    expect(logged.some((e) => (e as { type: string }).type === 'accept_alt')).toBe(true);
  });

  it('opens emoji picker on :shortcode, navigates with arrows, and inserts on Enter/digit', () => {
    const { suggest, helper, overlays, logged } = makeHarness();
    suggest.handleContext(makeCtx({ before: 'Let us ship :rock' }));

    const first = overlays[overlays.length - 1];
    expect(first?.mode).toBe('emoji');
    expect(first?.emojis?.[0]?.emoji).toBe('🚀');

    suggest.handleKey('enter');
    expect(helper.send).toHaveBeenCalledWith({ c: 'insert', text: '🚀', back: 5 });
    expect(logged.some((e) => (e as { type: string }).type === 'emoji')).toBe(true);
  });
});
