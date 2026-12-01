import { describe, expect, it, vi } from 'vitest';
import { DEFAULT_SETTINGS, type AppSettings } from '../src/main/db/repos/settings';
import type { HelperContext } from '../src/main/helper/types';
import { passesLuhn, sanitizeWritingSegment } from '../src/main/personal/Sanitizer';
import { extractVocabTerms } from '../src/main/personal/Vocab';
import { extractTerminalAgentPrompt } from '../src/main/rules/TerminalAgent';
import { SuggestionEngine } from '../src/main/suggest/SuggestionEngine';

describe('Sanitizer (M4)', () => {
  it('strips API keys, GitHub tokens, AWS keys, JWTs, and long hex strings', () => {
    const raw =
      'Please deploy with sk-proj-abc1234567890123456 and ghp_1234567890abcdefghij1234567890 and AKIAIOSFODNN7EXAMPLE today';
    const cleaned = sanitizeWritingSegment(raw);
    expect(cleaned).toBe('Please deploy with and and today');
  });

  it('strips Luhn-valid credit card numbers', () => {
    expect(passesLuhn('4532015112830366')).toBe(true);
    const cleaned = sanitizeWritingSegment('My card number is 4532-0151-1283-0366 thanks');
    expect(cleaned).toBe('My card number is thanks');
  });

  it('rejects password manager apps and segments shorter than 3 words', () => {
    expect(
      sanitizeWritingSegment('This is a normal sentence', 'com.1password.1password'),
    ).toBeNull();
    expect(sanitizeWritingSegment('only two')).toBeNull();
  });
});

describe('Vocab extraction (M4)', () => {
  it('extracts mid-sentence proper names, technical identifiers, and domain words', () => {
    const terms = extractVocabTerms(
      'I asked Upal to review typenflow and CGEventTap architecture yesterday.',
    );
    const names = terms.filter((t) => t.kind === 'name').map((t) => t.term);
    const words = terms.filter((t) => t.kind === 'word').map((t) => t.term);

    expect(names).toContain('Upal');
    expect(words).toContain('CGEventTap');
    expect(words).toContain('typenflow');
    expect(words).toContain('architecture');
  });
});

describe('TerminalAgent detection & prompt extraction (M4)', () => {
  it('detects Claude Code TUI and extracts only the active prompt line', () => {
    const buffer = [
      '╭────────────────────────────────╮',
      '│ ✻ Welcome to Claude Code!      │',
      '╰────────────────────────────────╯',
      '│ > refactor the database layer',
    ].join('\n');

    const res = extractTerminalAgentPrompt(buffer);
    expect(res.detected).toBe(true);
    expect(res.agent).toBe('claude-code');
    expect(res.promptText).toBe('refactor the database layer');
  });

  it('ignores ordinary shell scrollback without agent markers', () => {
    const buffer = 'upal@macbook ~ % ls -la\ntotal 16\ndrwxr-xr-x 5 upal staff';
    const res = extractTerminalAgentPrompt(buffer);
    expect(res.detected).toBe(false);
  });
});

describe('Battery mode in SuggestionEngine (M4)', () => {
  it('blocks automatic completion on battery when onRequestOnly is true and triggers on Option+Tab', async () => {
    const settings: AppSettings = {
      ...DEFAULT_SETTINGS,
      debounceMs: 0,
      battery: { onRequestOnly: true, shorter: true },
    };

    const helper = {
      status: {
        running: true,
        trusted: true,
        macos: '27.2.1',
        fm: 'available',
        activeApp: { bundleId: 'com.apple.Notes', name: 'Notes' },
      },
      send: vi.fn(),
      arm: vi.fn(),
      armSuggestion: vi.fn(),
      disarm: vi.fn(),
    };

    const complete = vi.fn(async (req: { length: string }) => ({
      text: ' right away',
      latencyMs: 40,
      engine: 'apple' as const,
      requestedLength: req.length,
    }));

    const engine = {
      id: 'apple' as const,
      status: vi.fn(async () => ({ state: 'ready' as const })),
      warmup: vi.fn(async () => {}),
      complete,
      dispose: vi.fn(async () => {}),
    };

    const suggest = new SuggestionEngine(
      helper as never,
      engine as never,
      { getAll: () => settings, get: <K extends keyof AppSettings>(k: K) => settings[k] } as never,
      { evaluate: () => ({ allowed: true, kind: 'notes' as const, recordAllowed: true }) } as never,
      { log: vi.fn() } as never,
      vi.fn(),
      { isOnBattery: () => true },
    );

    const ctx: HelperContext = {
      t: 'ctx',
      seq: 1,
      bundleId: 'com.apple.Notes',
      role: 'AXTextArea',
      subrole: '',
      desc: '',
      elementId: 1,
      before: 'Please send it',
      after: '',
      selLen: 0,
      caret: { x: 100, y: 100, w: 1, h: 16 },
      wordCompletions: [],
    };

    // Automatic context should NOT call the model on battery when onRequestOnly is enabled
    suggest.handleContext(ctx);
    await new Promise((r) => setTimeout(r, 20));
    expect(complete).not.toHaveBeenCalled();
    expect(helper.arm).toHaveBeenCalledWith(expect.objectContaining({ trigger: true }));

    // Pressing Option+Tab ('trigger') SHOULD call the model with length capped to 'short'
    suggest.handleKey('trigger');
    await new Promise((r) => setTimeout(r, 20));
    expect(complete).toHaveBeenCalledTimes(1);
    expect(complete.mock.calls[0]?.[0].length).toBe('short');
  });
});
