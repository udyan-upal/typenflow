import { runInTransaction, type SqliteDb } from '../index';

export type AppRuleMode = 'auto' | 'on' | 'off' | 'chat_only' | 'agent_only';
export type AppKind =
  | 'mail'
  | 'chat'
  | 'doc'
  | 'browser'
  | 'terminal'
  | 'code'
  | 'notes'
  | 'other';

export interface AppRule {
  bundleId: string;
  name: string;
  mode: AppRuleMode;
  kind: AppKind;
  record: boolean;
  updatedAt: number;
}

export const PASSWORD_MANAGER_BUNDLE_IDS = new Set<string>([
  'com.1password.1password',
  'com.agilebits.onepassword7',
  'com.bitwarden.desktop',
  'com.apple.keychainaccess',
  'com.dashlane.Dashlane',
  'ch.protonmail.pass',
  'com.keepassxc.keepassxc',
]);

const SEEDED_RULES: Array<{
  bundleId: string;
  name: string;
  mode: AppRuleMode;
  kind: AppKind;
  record: number;
}> = [
  // Password managers — always off
  { bundleId: 'com.1password.1password', name: '1Password', mode: 'off', kind: 'other', record: 0 },
  { bundleId: 'com.agilebits.onepassword7', name: '1Password 7', mode: 'off', kind: 'other', record: 0 },
  { bundleId: 'com.bitwarden.desktop', name: 'Bitwarden', mode: 'off', kind: 'other', record: 0 },
  { bundleId: 'com.apple.keychainaccess', name: 'Keychain Access', mode: 'off', kind: 'other', record: 0 },
  { bundleId: 'com.dashlane.Dashlane', name: 'Dashlane', mode: 'off', kind: 'other', record: 0 },
  { bundleId: 'ch.protonmail.pass', name: 'Proton Pass', mode: 'off', kind: 'other', record: 0 },
  // Code editors — off by default
  { bundleId: 'com.microsoft.VSCode', name: 'Visual Studio Code', mode: 'off', kind: 'code', record: 0 },
  { bundleId: 'com.todesktop.230313mzl4w4u92', name: 'Cursor', mode: 'off', kind: 'code', record: 0 },
  { bundleId: 'dev.zed.Zed', name: 'Zed', mode: 'off', kind: 'code', record: 0 },
  { bundleId: 'com.jetbrains.intellij', name: 'IntelliJ IDEA', mode: 'off', kind: 'code', record: 0 },
  { bundleId: 'com.jetbrains.WebStorm', name: 'WebStorm', mode: 'off', kind: 'code', record: 0 },
  { bundleId: 'com.jetbrains.pycharm', name: 'PyCharm', mode: 'off', kind: 'code', record: 0 },
  // Terminals — agent_only by default
  { bundleId: 'com.apple.Terminal', name: 'Terminal', mode: 'agent_only', kind: 'terminal', record: 0 },
  { bundleId: 'com.googlecode.iterm2', name: 'iTerm2', mode: 'agent_only', kind: 'terminal', record: 0 },
  { bundleId: 'com.mitchellh.ghostty', name: 'Ghostty', mode: 'agent_only', kind: 'terminal', record: 0 },
  { bundleId: 'dev.warp.Warp-Stable', name: 'Warp', mode: 'agent_only', kind: 'terminal', record: 0 },
  { bundleId: 'com.github.wez.wezterm', name: 'WezTerm', mode: 'agent_only', kind: 'terminal', record: 0 },
  { bundleId: 'net.kovidgoyal.kitty', name: 'kitty', mode: 'agent_only', kind: 'terminal', record: 0 },
];

export function seedDefaultAppRules(db: SqliteDb): void {
  const insert = db.prepare(
    `INSERT OR IGNORE INTO app_rules (bundle_id, name, mode, kind, record, updated_at)
     VALUES (?, ?, ?, ?, ?, ?)`
  );
  const now = Date.now();
  runInTransaction(db, () => {
    for (const r of SEEDED_RULES) {
      insert.run(r.bundleId, r.name, r.mode, r.kind, r.record, now);
    }
  });
}

export class AppRulesRepo {
  constructor(private readonly db: SqliteDb) {}

  list(): AppRule[] {
    const rows = this.db
      .prepare('SELECT bundle_id, name, mode, kind, record, updated_at FROM app_rules ORDER BY name ASC, bundle_id ASC')
      .all() as Array<{
      bundle_id: string;
      name: string | null;
      mode: AppRuleMode;
      kind: AppKind | null;
      record: number;
      updated_at: number;
    }>;

    return rows.map((r) => ({
      bundleId: r.bundle_id,
      name: r.name ?? r.bundle_id,
      mode: r.mode,
      kind: r.kind ?? 'other',
      record: Boolean(r.record),
      updatedAt: r.updated_at,
    }));
  }

  get(bundleId: string): AppRule | null {
    const row = this.db
      .prepare('SELECT bundle_id, name, mode, kind, record, updated_at FROM app_rules WHERE bundle_id = ?')
      .get(bundleId) as
      | {
          bundle_id: string;
          name: string | null;
          mode: AppRuleMode;
          kind: AppKind | null;
          record: number;
          updated_at: number;
        }
      | undefined;
    if (!row) return null;
    return {
      bundleId: row.bundle_id,
      name: row.name ?? row.bundle_id,
      mode: row.mode,
      kind: row.kind ?? 'other',
      record: Boolean(row.record),
      updatedAt: row.updated_at,
    };
  }

  ensureSeen(bundleId: string, name: string, inferredKind: AppKind): AppRule {
    const existing = this.get(bundleId);
    if (existing) return existing;

    const isPwd = PASSWORD_MANAGER_BUNDLE_IDS.has(bundleId);
    const mode: AppRuleMode = isPwd ? 'off' : 'auto';
    const record = isPwd ? 0 : 1;
    const now = Date.now();
    this.db
      .prepare(
        `INSERT OR IGNORE INTO app_rules (bundle_id, name, mode, kind, record, updated_at)
         VALUES (?, ?, ?, ?, ?, ?)`
      )
      .run(bundleId, name || bundleId, mode, inferredKind, record, now);
    return {
      bundleId,
      name: name || bundleId,
      mode,
      kind: inferredKind,
      record: Boolean(record),
      updatedAt: now,
    };
  }

  setMode(bundleId: string, mode: AppRuleMode, name?: string): void {
    const safeMode: AppRuleMode = PASSWORD_MANAGER_BUNDLE_IDS.has(bundleId) ? 'off' : mode;
    this.db
      .prepare(
        `INSERT INTO app_rules (bundle_id, name, mode, kind, record, updated_at)
         VALUES (?, ?, ?, 'other', 1, ?)
         ON CONFLICT(bundle_id) DO UPDATE SET mode = excluded.mode, updated_at = excluded.updated_at`
      )
      .run(bundleId, name ?? bundleId, safeMode, Date.now());
  }
}
