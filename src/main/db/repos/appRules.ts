import type { SqliteDb } from '../index';

export type AppRuleMode = 'auto' | 'on' | 'off' | 'chat_only' | 'agent_only';
export type AppKind = 'mail' | 'chat' | 'doc' | 'browser' | 'terminal' | 'code' | 'notes' | 'other';

export interface AppRule {
  bundleId: string;
  name: string;
  mode: AppRuleMode;
  kind: AppKind;
  record: boolean;
  locked?: boolean;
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

export class AppRulesRepo {
  constructor(private readonly db: SqliteDb) {}

  list(): AppRule[] {
    const rows = this.db
      .prepare(
        'SELECT bundle_id, name, mode, kind, record, updated_at FROM app_rules ORDER BY name ASC, bundle_id ASC',
      )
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
      mode: PASSWORD_MANAGER_BUNDLE_IDS.has(r.bundle_id) ? 'off' : r.mode,
      kind: r.kind ?? 'other',
      record: Boolean(r.record),
      locked: PASSWORD_MANAGER_BUNDLE_IDS.has(r.bundle_id),
      updatedAt: r.updated_at,
    }));
  }

  get(bundleId: string): AppRule | null {
    const row = this.db
      .prepare(
        'SELECT bundle_id, name, mode, kind, record, updated_at FROM app_rules WHERE bundle_id = ?',
      )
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
      mode: PASSWORD_MANAGER_BUNDLE_IDS.has(row.bundle_id) ? 'off' : row.mode,
      kind: row.kind ?? 'other',
      record: Boolean(row.record),
      locked: PASSWORD_MANAGER_BUNDLE_IDS.has(row.bundle_id),
      updatedAt: row.updated_at,
    };
  }

  setMode(bundleId: string, mode: AppRuleMode, name?: string, kind: AppKind = 'other'): void {
    const safeMode: AppRuleMode = PASSWORD_MANAGER_BUNDLE_IDS.has(bundleId) ? 'off' : mode;
    const record = PASSWORD_MANAGER_BUNDLE_IDS.has(bundleId) ? 0 : 1;
    this.db
      .prepare(
        `INSERT INTO app_rules (bundle_id, name, mode, kind, record, updated_at)
         VALUES (?, ?, ?, ?, ?, ?)
         ON CONFLICT(bundle_id) DO UPDATE SET
           name = excluded.name,
           mode = excluded.mode,
           kind = excluded.kind,
           updated_at = excluded.updated_at`,
      )
      .run(bundleId, name ?? bundleId, safeMode, kind, record, Date.now());
  }
}
