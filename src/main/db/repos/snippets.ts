import type { SqliteDb } from '../index';

export interface Snippet {
  trigger: string;
  body: string;
}

export class SnippetsRepo {
  constructor(private readonly db: SqliteDb) {}

  list(): Snippet[] {
    return this.db
      .prepare('SELECT trigger, body FROM snippets ORDER BY trigger ASC')
      .all() as unknown as Snippet[];
  }

  upsert(trigger: string, body: string): Snippet[] {
    const cleanTrigger = trigger.trim();
    const cleanBody = body.trim();
    if (cleanTrigger.length < 2 || cleanBody.length === 0) {
      return this.list();
    }
    this.db
      .prepare(
        `INSERT INTO snippets (trigger, body) VALUES (?, ?)
         ON CONFLICT(trigger) DO UPDATE SET body = excluded.body`,
      )
      .run(cleanTrigger, cleanBody);
    return this.list();
  }

  remove(trigger: string): Snippet[] {
    this.db.prepare('DELETE FROM snippets WHERE trigger = ?').run(trigger);
    return this.list();
  }

  matchSuffix(before: string): Snippet | null {
    if (!before || before.length < 2) return null;
    const all = this.list();
    if (all.length === 0) return null;

    // Sort longest trigger first for deterministic matching
    all.sort((a, b) => b.trigger.length - a.trigger.length);

    for (const snip of all) {
      if (!before.endsWith(snip.trigger)) continue;
      const boundaryIdx = before.length - snip.trigger.length - 1;
      if (boundaryIdx < 0 || /[\s([{]/.test(before[boundaryIdx])) {
        return snip;
      }
    }
    return null;
  }
}
