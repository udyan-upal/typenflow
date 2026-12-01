import { DatabaseSync } from 'node:sqlite';
import { describe, expect, it, vi } from 'vitest';
import { DEFAULT_SETTINGS, type AppSettings } from '../src/main/db/repos/settings';
import { SnippetsRepo } from '../src/main/db/repos/snippets';
import type { HelperContext } from '../src/main/helper/types';
import { SuggestionEngine } from '../src/main/suggest/SuggestionEngine';

function createInMemorySnippetsRepo(): SnippetsRepo {
  const db = new DatabaseSync(':memory:');
  db.exec(`
    CREATE TABLE snippets (
      trigger TEXT PRIMARY KEY,
      body TEXT NOT NULL
    );
  `);
  return new SnippetsRepo(db);
}

describe('SnippetsRepo (M5)', () => {
  it('supports upsert, list, remove, and word-boundary suffix matching', () => {
    const repo = createInMemorySnippetsRepo();
    repo.upsert(';sig', 'Best regards,\nAlex');
    repo.upsert(';siglong', 'Warmest regards, Alex');

    expect(repo.list()).toHaveLength(2);
    expect(repo.matchSuffix(';sig')?.body).toBe('Best regards,\nAlex');
    expect(repo.matchSuffix('Thanks a lot ;sig')?.trigger).toBe(';sig');
    expect(repo.matchSuffix('Thanks ;siglong')?.trigger).toBe(';siglong');
    expect(repo.matchSuffix('hello;sig')).toBeNull();

    repo.remove(';sig');
    expect(repo.list()).toHaveLength(1);
    expect(repo.matchSuffix(';sig')).toBeNull();
  });
});

describe('Snippets in SuggestionEngine (M5)', () => {
  it('shows snippet preview pill and expands full body on Tab', () => {
    const snippetsRepo = createInMemorySnippetsRepo();
    snippetsRepo.upsert('/meet', 'https://example.com/meeting');

    const settings: AppSettings = { ...DEFAULT_SETTINGS };
    const helper = {
      status: {
        running: true,
        trusted: true,
        screenTrusted: false,
        macos: '27.2.1',
        fm: 'available',
        activeApp: { bundleId: 'com.apple.Notes', name: 'Notes' },
      },
      send: vi.fn(),
      arm: vi.fn(),
      armSuggestion: vi.fn(),
      disarm: vi.fn(),
    };
    const engine = {
      id: 'apple' as const,
      status: vi.fn(async () => ({ state: 'ready' as const })),
      warmup: vi.fn(async () => {}),
      complete: vi.fn(),
      dispose: vi.fn(async () => {}),
    };
    const onOverlay = vi.fn();

    const suggest = new SuggestionEngine(
      helper as never,
      engine as never,
      { getAll: () => settings, get: <K extends keyof AppSettings>(k: K) => settings[k] } as never,
      { evaluate: () => ({ allowed: true, kind: 'notes' as const, recordAllowed: true }) } as never,
      { log: vi.fn() } as never,
      onOverlay,
      { snippetsRepo },
    );

    const ctx: HelperContext = {
      t: 'ctx',
      seq: 1,
      bundleId: 'com.apple.Notes',
      role: 'AXTextArea',
      subrole: '',
      desc: '',
      elementId: 1,
      before: 'Book a slot here: /meet',
      after: '',
      selLen: 0,
      caret: { x: 100, y: 100, w: 1, h: 16 },
      wordCompletions: [],
    };

    suggest.handleContext(ctx);
    expect(onOverlay).toHaveBeenCalledWith(
      expect.objectContaining({
        hidden: false,
        mode: 'typo',
        typo: expect.objectContaining({
          word: '/meet',
          fix: 'https://example.com/meeting',
        }),
      }),
    );
    expect(engine.complete).not.toHaveBeenCalled();

    suggest.handleKey('tab');
    expect(helper.send).toHaveBeenCalledWith({
      c: 'insert',
      text: 'https://example.com/meeting',
      back: 5,
    });
  });
});
