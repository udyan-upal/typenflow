import { describe, expect, it, vi } from 'vitest';
import type { AppKind } from '../src/main/db/repos/appRules';
import { DEFAULT_SETTINGS, type AppSettings } from '../src/main/db/repos/settings';
import type { CompletionRequest, CompletionResult } from '../src/main/engines/types';
import type { HelperContext } from '../src/main/helper/types';
import { type OverlayRenderPayload, SuggestionEngine } from '../src/main/suggest/SuggestionEngine';

type Complete = (
  req: CompletionRequest,
  signal: AbortSignal,
  onPartial?: (partial: string) => void,
) => Promise<CompletionResult>;

function makeCtx(overrides: Partial<HelperContext> = {}): HelperContext {
  return {
    t: 'ctx',
    seq: 1,
    bundleId: 'net.whatsapp.WhatsApp',
    windowTitle: 'Emran',
    role: 'AXTextArea',
    subrole: '',
    desc: '',
    elementId: 7,
    before: 'that build is finally green ',
    after: '',
    selLen: 0,
    caret: { x: 100, y: 100, w: 1, h: 16 },
    wordCompletions: [],
    ...overrides,
  };
}

function makeHarness(options: {
  settings?: Partial<AppSettings>;
  kind?: AppKind;
  complete: Complete;
  verify?: (req: CompletionRequest, candidate: string, signal: AbortSignal) => Promise<boolean>;
}) {
  const settings: AppSettings = { ...DEFAULT_SETTINGS, debounceMs: 0, ...options.settings };
  const kind = options.kind ?? 'chat';
  const sent: unknown[] = [];
  const overlays: OverlayRenderPayload[] = [];
  const events: Array<Record<string, unknown>> = [];

  const helper = {
    status: {
      running: true,
      trusted: true,
      macos: '27.2.1',
      fm: 'available',
      activeApp: { bundleId: 'net.whatsapp.WhatsApp', name: 'WhatsApp' },
    },
    send: vi.fn((cmd: unknown) => sent.push(cmd)),
    arm: vi.fn((opts: unknown) => sent.push({ c: 'state', ...(opts as object) })),
    disarm: vi.fn(),
  };

  const complete = vi.fn(options.complete);
  const engine = {
    id: 'apple' as const,
    status: vi.fn(async () => ({ state: 'ready' as const })),
    warmup: vi.fn(async () => {}),
    complete,
    ...(options.verify ? { verify: vi.fn(options.verify) } : {}),
    dispose: vi.fn(async () => {}),
  };

  const settingsRepo = {
    getAll: () => settings,
    get: <K extends keyof AppSettings>(k: K) => settings[k],
  };
  const appRules = {
    evaluate: () => ({ allowed: true, kind, recordAllowed: true }),
  };
  const eventsRepo = {
    log: vi.fn((entry: Record<string, unknown>) => events.push(entry)),
  };

  const suggest = new SuggestionEngine(
    helper as never,
    engine as never,
    settingsRepo as never,
    appRules as never,
    eventsRepo as never,
    (payload) => overlays.push(payload),
  );

  return { suggest, complete, events, overlays, sent };
}

const flush = () => new Promise((resolve) => setTimeout(resolve, 10));

describe('SuggestionEngine quality gate', () => {
  it('drops a mid-context echo without painting it, and remembers the tombstone', async () => {
    const echo = ' of data opensourced by nvidia. guess what ?';
    const { suggest, complete, events, overlays } = makeHarness({
      kind: 'chat',
      complete: async (_req, _signal, onPartial) => {
        onPartial?.(echo);
        return { text: echo, latencyMs: 40, engine: 'apple' };
      },
    });

    const ctx = makeCtx({ before: '1.32PB of data opensourced by nvidia. guess what ? ' });
    suggest.handleContext(ctx);
    await flush();

    expect(complete).toHaveBeenCalledTimes(1);
    expect(events.some((e) => e.type === 'dropped')).toBe(true);
    expect(overlays.every((o) => !o.text)).toBe(true);

    // Well past the 1.5 s jitter guard, the negative cache must still prevent a retry.
    const now = Date.now();
    const spy = vi.spyOn(Date, 'now').mockReturnValue(now + 5000);
    suggest.handleContext(ctx);
    await flush();
    expect(complete).toHaveBeenCalledTimes(1);
    spy.mockRestore();

    // An explicit Option+Tab must retry even while the tombstone is still fresh.
    suggest.handleContext(ctx, true);
    await flush();
    expect(complete).toHaveBeenCalledTimes(2);
  });

  it('shows a clean suggestion, applies the chat word cap, and serves it from cache', async () => {
    const { suggest, complete, events, overlays } = makeHarness({
      kind: 'chat',
      complete: async () => ({ text: ' so we can ship tonight', latencyMs: 40, engine: 'apple' }),
    });

    const ctx = makeCtx();
    suggest.handleContext(ctx);
    await flush();

    const shown = overlays.filter((o) => o.text).map((o) => o.text);
    expect(shown).toContain('so we can ship');
    expect(events.some((e) => e.type === 'shown')).toBe(true);

    suggest.handleContext(ctx);
    await flush();
    expect(complete).toHaveBeenCalledTimes(1);
    expect(overlays.filter((o) => o.text).length).toBeGreaterThanOrEqual(2);
  });

  it('holds back an echoing stream but paints the clean final text', async () => {
    const { suggest, overlays } = makeHarness({
      kind: 'notes',
      complete: async (_req, _signal, onPartial) => {
        onPartial?.(' the deploy logs');
        return { text: ' and restart the service', latencyMs: 40, engine: 'apple' };
      },
    });

    suggest.handleContext(makeCtx({ before: 'Let me check the deploy logs now' }));
    await flush();

    const texts = overlays.filter((o) => o.text).map((o) => o.text ?? '');
    expect(texts.some((t) => t.includes('the deploy logs'))).toBe(false);
    expect(texts).toContain(' and restart the service');
  });

  it('separates typing over a suggestion from editing it away', async () => {
    const { suggest, events } = makeHarness({
      kind: 'chat',
      complete: async () => ({ text: ' so we can ship tonight', latencyMs: 40, engine: 'apple' }),
    });

    const ctx = makeCtx();
    suggest.handleContext(ctx);
    await flush();

    suggest.handleTyping();
    suggest.handleContext(makeCtx({ before: `${ctx.before}x` }));
    await flush();
    expect(events.some((e) => e.type === 'typed_over')).toBe(true);

    suggest.handleContext(ctx);
    await flush();
    suggest.handleTyping();
    suggest.handleContext(makeCtx({ before: ctx.before.slice(0, -1) }));
    await flush();
    expect(events.some((e) => e.type === 'cancelled_by_edit')).toBe(true);
  });

  it('never suggests inside a search field', async () => {
    const { suggest, complete, overlays } = makeHarness({
      complete: async () => ({ text: ' anything', latencyMs: 10, engine: 'apple' }),
    });

    suggest.handleContext(makeCtx({ subrole: 'AXSearchField', before: 'nvidia' }));
    await flush();

    expect(complete).not.toHaveBeenCalled();
    expect(overlays.every((o) => !o.text)).toBe(true);
  });

  it('drops text copied from an opt-in transcript', async () => {
    const { suggest, events } = makeHarness({
      kind: 'chat',
      settings: { chatContext: true },
      complete: async () => ({ text: ' so we can ship tonight', latencyMs: 40, engine: 'apple' }),
    });

    suggest.handleTranscript({
      bundleId: 'net.whatsapp.WhatsApp',
      windowTitle: 'Emran',
      elementId: 7,
      text: 'so we can ship tonight, then celebrate the release',
    });
    suggest.handleContext(makeCtx({ before: 'the release is ready, ' }));
    await flush();

    expect(events.some((e) => e.type === 'dropped' && e.reason === 'echo-context')).toBe(true);
  });

  it('drops a risky suggestion when the opt-in verifier says no', async () => {
    const verify = vi.fn(async () => false);
    const { suggest, events } = makeHarness({
      kind: 'chat',
      settings: { verifySuggestions: true },
      complete: async () => ({ text: ' so we can ship tonight', latencyMs: 40, engine: 'apple' }),
      verify,
    });

    suggest.handleContext(makeCtx({ before: 'should we ship it ? ' }));
    await flush();

    expect(verify).toHaveBeenCalledTimes(1);
    expect(events.some((e) => e.type === 'dropped' && e.reason === 'verify-reject')).toBe(true);
  });

  it('keeps the suggestion when the verifier agrees', async () => {
    const { suggest, overlays } = makeHarness({
      kind: 'chat',
      settings: { verifySuggestions: true },
      complete: async () => ({ text: ' so we can ship tonight', latencyMs: 40, engine: 'apple' }),
      verify: async () => true,
    });

    suggest.handleContext(makeCtx({ before: 'should we ship it ? ' }));
    await flush();

    expect(overlays.some((o) => o.text === 'So we can ship')).toBe(true);
  });

  it('goes quiet for an app after eight unused suggestions', async () => {
    const messages = [
      'Message one is ready ',
      'Message two is ready ',
      'Message three is ready ',
      'Message four is ready ',
      'Message five is ready ',
      'Message six is ready ',
      'Message seven is ready ',
      'Message eight is ready ',
    ];
    const complete = vi.fn(async () => ({
      text: ' and then we ship',
      latencyMs: 20,
      engine: 'apple' as const,
    }));
    const { suggest } = makeHarness({
      kind: 'chat',
      settings: { adaptivePrecision: true },
      complete,
    });

    for (const before of messages) {
      suggest.handleContext(makeCtx({ before }));
      await flush();
    }
    expect(complete).toHaveBeenCalledTimes(8);

    suggest.handleContext(makeCtx({ before: 'Message nine is ready ' }));
    await flush();
    expect(complete).toHaveBeenCalledTimes(8);
  });
});
