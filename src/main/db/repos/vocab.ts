import { runInTransaction, type SqliteDb } from '../index';

export type VocabKind = 'word' | 'name' | 'phrase';

export interface VocabEntry {
  term: string;
  kind: VocabKind;
  count: number;
  lastSeen: number;
  pinned: boolean;
  blocked: boolean;
}

export class VocabRepo {
  constructor(private readonly db: SqliteDb) {}

  list(limit = 200): VocabEntry[] {
    const rows = this.db
      .prepare(
        `SELECT term, kind, count, last_seen, pinned, blocked
         FROM vocab
         ORDER BY pinned DESC, blocked ASC, count DESC, last_seen DESC
         LIMIT ?`,
      )
      .all(limit) as Array<{
      term: string;
      kind: VocabKind;
      count: number;
      last_seen: number;
      pinned: number;
      blocked: number;
    }>;

    return rows.map((r) => ({
      term: r.term,
      kind: r.kind,
      count: r.count,
      lastSeen: r.last_seen,
      pinned: Boolean(r.pinned),
      blocked: Boolean(r.blocked),
    }));
  }

  getTopActiveTerms(limit = 40): string[] {
    const rows = this.db
      .prepare(
        `SELECT term
         FROM vocab
         WHERE blocked = 0 AND (pinned = 1 OR count >= 2)
         ORDER BY pinned DESC, count DESC, last_seen DESC
         LIMIT ?`,
      )
      .all(limit) as Array<{ term: string }>;
    return rows.map((r) => r.term);
  }

  /** Terms the user explicitly pinned (or added by hand). Trustworthy by definition. */
  listPinned(limit = 12): string[] {
    const rows = this.db
      .prepare(
        `SELECT term
         FROM vocab
         WHERE blocked = 0 AND pinned = 1
         ORDER BY last_seen DESC
         LIMIT ?`,
      )
      .all(limit) as Array<{ term: string }>;
    return rows.map((r) => r.term);
  }

  upsertTerms(items: Array<{ term: string; kind: VocabKind }>): void {
    if (items.length === 0) return;
    const now = Date.now();
    const stmt = this.db.prepare(
      `INSERT INTO vocab (term, kind, count, last_seen, pinned, blocked)
       VALUES (?, ?, 1, ?, 0, 0)
       ON CONFLICT(term) DO UPDATE SET
         count = vocab.count + 1,
         last_seen = excluded.last_seen`,
    );
    runInTransaction(this.db, () => {
      for (const item of items) {
        const clean = item.term.trim();
        if (clean.length >= 2 && clean.length <= 48) {
          stmt.run(clean, item.kind, now);
        }
      }
    });
  }

  addManual(term: string, kind: VocabKind = 'word'): void {
    const clean = term.trim();
    if (clean.length < 2) return;
    this.db
      .prepare(
        `INSERT INTO vocab (term, kind, count, last_seen, pinned, blocked)
         VALUES (?, ?, 1, ?, 1, 0)
         ON CONFLICT(term) DO UPDATE SET
           pinned = 1,
           blocked = 0,
           last_seen = excluded.last_seen`,
      )
      .run(clean, kind, Date.now());
  }

  setPinned(term: string, pinned: boolean): void {
    this.db
      .prepare(
        'UPDATE vocab SET pinned = ?, blocked = CASE WHEN ? = 1 THEN 0 ELSE blocked END WHERE term = ?',
      )
      .run(pinned ? 1 : 0, pinned ? 1 : 0, term);
  }

  setBlocked(term: string, blocked: boolean): void {
    this.db
      .prepare(
        'UPDATE vocab SET blocked = ?, pinned = CASE WHEN ? = 1 THEN 0 ELSE pinned END WHERE term = ?',
      )
      .run(blocked ? 1 : 0, blocked ? 1 : 0, term);
  }

  remove(term: string): void {
    this.db.prepare('DELETE FROM vocab WHERE term = ?').run(term);
  }

  wipeAll(): void {
    this.db.prepare('DELETE FROM vocab').run();
  }
}
