import { runInTransaction, type SqliteDb } from '../index';

export type EngineId = 'apple' | 'gemma-mlx';
export type SuggestionLength = 'short' | 'medium' | 'sentence';
export type CodeEditorMode = 'off' | 'chat_only' | 'everywhere';
export type GhostColorPreset = 'auto' | 'mist' | 'sky' | 'lavender' | 'bronze';
export type ThemeMode = 'system' | 'light' | 'dark';

export interface BatterySettings {
  onRequestOnly: boolean;
  shorter: boolean;
}

export interface AppSettings {
  engine: EngineId;
  enabled: boolean;
  length: SuggestionLength;
  ghostColor: GhostColorPreset;
  theme: ThemeMode;
  tabAcceptsWholeLine: boolean;
  debounceMs: number;
  typoFix: boolean;
  alternatives: boolean;
  emoji: boolean;
  learn: boolean;
  screenContext: boolean;
  chatContext: boolean;
  verifySuggestions: boolean;
  adaptivePrecision: boolean;
  retentionDays: number;
  codeEditors: CodeEditorMode;
  terminalAgents: boolean;
  battery: BatterySettings;
  launchAtLogin: boolean;
  gemmaIdleShutdownMin: number;
  onboardingDone: boolean;
  aboutMe: string;
}

export const DEFAULT_SETTINGS: AppSettings = {
  engine: 'apple',
  enabled: true,
  length: 'medium',
  ghostColor: 'auto',
  theme: 'system',
  tabAcceptsWholeLine: false,
  debounceMs: 60,
  typoFix: false,
  alternatives: false,
  emoji: false,
  learn: false,
  screenContext: false,
  chatContext: false,
  verifySuggestions: false,
  adaptivePrecision: false,
  retentionDays: 90,
  codeEditors: 'off',
  terminalAgents: true,
  battery: { onRequestOnly: false, shorter: true },
  launchAtLogin: true,
  gemmaIdleShutdownMin: 15,
  onboardingDone: false,
  aboutMe: '',
};

export function seedDefaultSettings(db: SqliteDb): void {
  const insert = db.prepare(
    'INSERT OR IGNORE INTO settings (key, value, updated_at) VALUES (?, ?, ?)',
  );
  const now = Date.now();
  runInTransaction(db, () => {
    for (const [key, val] of Object.entries(DEFAULT_SETTINGS)) {
      insert.run(key, JSON.stringify(val), now);
    }
  });
}

export class SettingsRepo {
  constructor(private readonly db: SqliteDb) {}

  getAll(): AppSettings {
    const rows = this.db.prepare('SELECT key, value FROM settings').all() as Array<{
      key: string;
      value: string;
    }>;
    const result: Record<string, unknown> = { ...DEFAULT_SETTINGS };
    for (const row of rows) {
      if (row.key in DEFAULT_SETTINGS) {
        try {
          result[row.key] = JSON.parse(row.value);
        } catch {
          // Keep default on corrupt value
        }
      }
    }
    return result as unknown as AppSettings;
  }

  get<K extends keyof AppSettings>(key: K): AppSettings[K] {
    const row = this.db.prepare('SELECT value FROM settings WHERE key = ?').get(key) as
      | { value: string }
      | undefined;
    if (!row) return DEFAULT_SETTINGS[key];
    try {
      return JSON.parse(row.value) as AppSettings[K];
    } catch {
      return DEFAULT_SETTINGS[key];
    }
  }

  set<K extends keyof AppSettings>(key: K, value: AppSettings[K]): void {
    this.db
      .prepare(
        `INSERT INTO settings (key, value, updated_at) VALUES (?, ?, ?)
         ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`,
      )
      .run(key, JSON.stringify(value), Date.now());
  }

  update(patch: Partial<AppSettings>): AppSettings {
    runInTransaction(this.db, () => {
      for (const [key, value] of Object.entries(patch)) {
        if (key in DEFAULT_SETTINGS && value !== undefined) {
          this.set(key as keyof AppSettings, value as AppSettings[keyof AppSettings]);
        }
      }
    });
    return this.getAll();
  }
}
