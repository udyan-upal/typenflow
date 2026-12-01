import type { SqliteDb } from '../index';

export interface EncryptedSampleRow {
  id: number;
  ts: number;
  bundleId: string;
  appKind: string;
  textEnc: Uint8Array;
  words: number;
}

export class SamplesRepo {
  constructor(private readonly db: SqliteDb) {}

  insert(entry: {
    ts?: number;
    bundleId: string;
    appKind: string;
    textEnc: Buffer;
    words: number;
  }): void {
    this.db
      .prepare(
        `INSERT INTO samples (ts, bundle_id, app_kind, text_enc, words)
         VALUES (?, ?, ?, ?, ?)`,
      )
      .run(entry.ts ?? Date.now(), entry.bundleId, entry.appKind, entry.textEnc, entry.words);
  }

  listAll(limit = 500): EncryptedSampleRow[] {
    const rows = this.db
      .prepare(
        `SELECT id, ts, bundle_id, app_kind, text_enc, words
         FROM samples
         ORDER BY ts DESC
         LIMIT ?`,
      )
      .all(limit) as Array<{
      id: number;
      ts: number;
      bundle_id: string | null;
      app_kind: string | null;
      text_enc: Uint8Array;
      words: number;
    }>;

    return rows.map((r) => ({
      id: r.id,
      ts: r.ts,
      bundleId: r.bundle_id ?? '',
      appKind: r.app_kind ?? 'other',
      textEnc: r.text_enc,
      words: r.words,
    }));
  }

  /** Most recent encrypted samples for one app kind (uses idx_samples_kind_ts). */
  listRecentByKind(appKind: string, limit = 2): EncryptedSampleRow[] {
    const rows = this.db
      .prepare(
        `SELECT id, ts, bundle_id, app_kind, text_enc, words
         FROM samples
         WHERE app_kind = ?
         ORDER BY ts DESC
         LIMIT ?`,
      )
      .all(appKind, limit) as Array<{
      id: number;
      ts: number;
      bundle_id: string | null;
      app_kind: string | null;
      text_enc: Uint8Array;
      words: number;
    }>;

    return rows.map((r) => ({
      id: r.id,
      ts: r.ts,
      bundleId: r.bundle_id ?? '',
      appKind: r.app_kind ?? 'other',
      textEnc: r.text_enc,
      words: r.words,
    }));
  }

  count(): number {
    const row = this.db.prepare('SELECT COUNT(*) AS cnt FROM samples').get() as { cnt: number };
    return row?.cnt ?? 0;
  }

  pruneOlderThanDays(retentionDays: number): number {
    if (retentionDays <= 0) return 0; // 0 = forever
    const cutoff = Date.now() - retentionDays * 24 * 60 * 60 * 1000;
    const res = this.db.prepare('DELETE FROM samples WHERE ts < ?').run(cutoff);
    return Number(res.changes ?? 0);
  }

  wipeAll(): void {
    this.db.prepare('DELETE FROM samples').run();
  }
}
