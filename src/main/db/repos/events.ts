import { runInTransaction, type SqliteDb } from '../index';

export type SuggestionEventType =
  | 'shown'
  | 'accept_word'
  | 'accept_all'
  | 'accept_alt'
  | 'typo_fix'
  | 'emoji'
  | 'dismissed'
  | 'typed_over';

export interface StatsSummary {
  today: {
    shown: number;
    accepted: number;
    wordsSaved: number;
    charsSaved: number;
    avgLatencyMs: number;
  };
  allTime: {
    shown: number;
    accepted: number;
    wordsSaved: number;
    charsSaved: number;
  };
}

function todayKey(ts: number = Date.now()): string {
  const d = new Date(ts);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export class EventsRepo {
  constructor(private readonly db: SqliteDb) {}

  log(entry: {
    bundleId: string;
    engine: string;
    type: SuggestionEventType;
    words?: number;
    chars?: number;
    latencyMs?: number;
  }): void {
    const ts = Date.now();
    const words = entry.words ?? 0;
    const chars = entry.chars ?? 0;
    const latency = entry.latencyMs ?? null;
    const day = todayKey(ts);

    const isShown = entry.type === 'shown' ? 1 : 0;
    const isAccepted =
      entry.type === 'accept_word' ||
      entry.type === 'accept_all' ||
      entry.type === 'accept_alt' ||
      entry.type === 'typo_fix' ||
      entry.type === 'emoji'
        ? 1
        : 0;

    runInTransaction(this.db, () => {
      this.db
        .prepare(
          `INSERT INTO events (ts, bundle_id, engine, type, words, chars, latency_ms)
           VALUES (?, ?, ?, ?, ?, ?, ?)`
        )
        .run(ts, entry.bundleId, entry.engine, entry.type, words, chars, latency);

      this.db
        .prepare(
          `INSERT INTO daily_stats (day, shown, accepted, words_saved, chars_saved, avg_latency)
           VALUES (?, ?, ?, ?, ?, ?)
           ON CONFLICT(day) DO UPDATE SET
             shown = daily_stats.shown + excluded.shown,
             accepted = daily_stats.accepted + excluded.accepted,
             words_saved = daily_stats.words_saved + excluded.words_saved,
             chars_saved = daily_stats.chars_saved + excluded.chars_saved,
             avg_latency = CASE
               WHEN excluded.avg_latency IS NULL THEN daily_stats.avg_latency
               WHEN daily_stats.avg_latency IS NULL THEN excluded.avg_latency
               ELSE (daily_stats.avg_latency * 0.85) + (excluded.avg_latency * 0.15)
             END`
        )
        .run(day, isShown, isAccepted, words, chars, latency);
    });
  }

  getSummary(): StatsSummary {
    const day = todayKey();
    const todayRow = this.db
      .prepare('SELECT shown, accepted, words_saved, chars_saved, avg_latency FROM daily_stats WHERE day = ?')
      .get(day) as
      | {
          shown: number;
          accepted: number;
          words_saved: number;
          chars_saved: number;
          avg_latency: number | null;
        }
      | undefined;

    const allRow = this.db
      .prepare(
        `SELECT
           COALESCE(SUM(shown), 0) AS shown,
           COALESCE(SUM(accepted), 0) AS accepted,
           COALESCE(SUM(words_saved), 0) AS words_saved,
           COALESCE(SUM(chars_saved), 0) AS chars_saved
         FROM daily_stats`
      )
      .get() as {
      shown: number;
      accepted: number;
      words_saved: number;
      chars_saved: number;
    };

    return {
      today: {
        shown: todayRow?.shown ?? 0,
        accepted: todayRow?.accepted ?? 0,
        wordsSaved: todayRow?.words_saved ?? 0,
        charsSaved: todayRow?.chars_saved ?? 0,
        avgLatencyMs: Math.round(todayRow?.avg_latency ?? 0),
      },
      allTime: {
        shown: allRow.shown,
        accepted: allRow.accepted,
        wordsSaved: allRow.words_saved,
        charsSaved: allRow.chars_saved,
      },
    };
  }
}
