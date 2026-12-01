import { runInTransaction, type SqliteDb } from '../index';

export type SuggestionEventType =
  | 'shown'
  | 'accept_word'
  | 'accept_all'
  | 'accept_alt'
  | 'typo_fix'
  | 'emoji'
  | 'dismissed'
  | 'typed_over'
  | 'cancelled_by_edit'
  | 'dropped';

export interface DiagnosticsSummary {
  todayDrops: Array<{ reason: string; count: number }>;
  ttft: { p50Ms: number; p95Ms: number; sampleCount: number };
  latency: { p50Ms: number; p95Ms: number; sampleCount: number };
  perApp: Array<{
    bundleId: string;
    shown: number;
    accepted: number;
    typedOver: number;
    acceptanceRate: number;
  }>;
}

export interface DailyStatRow {
  day: string;
  shown: number;
  accepted: number;
  wordsSaved: number;
  charsSaved: number;
  avgLatencyMs: number;
}

export interface StatsSummary {
  today: {
    shown: number;
    accepted: number;
    wordsSaved: number;
    charsSaved: number;
    avgLatencyMs: number;
  };
  last7Days: {
    shown: number;
    accepted: number;
    wordsSaved: number;
    charsSaved: number;
    acceptanceRate: number;
    daily: DailyStatRow[];
  };
  allTime: {
    shown: number;
    accepted: number;
    wordsSaved: number;
    charsSaved: number;
    acceptanceRate: number;
  };
  latency: {
    p50Ms: number;
    p95Ms: number;
    sampleCount: number;
  };
}

function dayKey(ts: number = Date.now()): string {
  const d = new Date(ts);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function percentile(sorted: number[], p: number): number {
  if (sorted.length === 0) return 0;
  const idx = Math.min(sorted.length - 1, Math.max(0, Math.ceil((p / 100) * sorted.length) - 1));
  return Math.round(sorted[idx]);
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
    ttftMs?: number;
    reason?: string;
  }): void {
    const ts = Date.now();
    const words = entry.words ?? 0;
    const chars = entry.chars ?? 0;
    const latency = entry.latencyMs ?? null;
    const ttft = entry.ttftMs ?? null;
    const day = dayKey(ts);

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
          `INSERT INTO events (ts, bundle_id, engine, type, words, chars, latency_ms, ttft_ms, reason)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        )
        .run(
          ts,
          entry.bundleId,
          entry.engine,
          entry.type,
          words,
          chars,
          latency,
          ttft,
          entry.reason ?? null,
        );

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
             END`,
        )
        .run(day, isShown, isAccepted, words, chars, latency);
    });
  }

  getSummary(): StatsSummary {
    const today = dayKey();
    const sevenDaysAgo = dayKey(Date.now() - 6 * 24 * 60 * 60 * 1000);

    const todayRow = this.db
      .prepare(
        'SELECT shown, accepted, words_saved, chars_saved, avg_latency FROM daily_stats WHERE day = ?',
      )
      .get(today) as
      | {
          shown: number;
          accepted: number;
          words_saved: number;
          chars_saved: number;
          avg_latency: number | null;
        }
      | undefined;

    const weekRows = this.db
      .prepare(
        `SELECT day, shown, accepted, words_saved, chars_saved, avg_latency
         FROM daily_stats
         WHERE day >= ?
         ORDER BY day ASC`,
      )
      .all(sevenDaysAgo) as Array<{
      day: string;
      shown: number;
      accepted: number;
      words_saved: number;
      chars_saved: number;
      avg_latency: number | null;
    }>;

    const weekShown = weekRows.reduce((s, r) => s + r.shown, 0);
    const weekAccepted = weekRows.reduce((s, r) => s + r.accepted, 0);
    const weekWords = weekRows.reduce((s, r) => s + r.words_saved, 0);
    const weekChars = weekRows.reduce((s, r) => s + r.chars_saved, 0);

    const allRow = this.db
      .prepare(
        `SELECT
           COALESCE(SUM(shown), 0) AS shown,
           COALESCE(SUM(accepted), 0) AS accepted,
           COALESCE(SUM(words_saved), 0) AS words_saved,
           COALESCE(SUM(chars_saved), 0) AS chars_saved
         FROM daily_stats`,
      )
      .get() as {
      shown: number;
      accepted: number;
      words_saved: number;
      chars_saved: number;
    };

    const latencyRows = this.db
      .prepare(
        `SELECT latency_ms
         FROM events
         WHERE latency_ms IS NOT NULL AND latency_ms > 0
         ORDER BY ts DESC
         LIMIT 500`,
      )
      .all() as Array<{ latency_ms: number }>;

    const sortedLatencies = latencyRows.map((r) => r.latency_ms).sort((a, b) => a - b);

    return {
      today: {
        shown: todayRow?.shown ?? 0,
        accepted: todayRow?.accepted ?? 0,
        wordsSaved: todayRow?.words_saved ?? 0,
        charsSaved: todayRow?.chars_saved ?? 0,
        avgLatencyMs: Math.round(todayRow?.avg_latency ?? 0),
      },
      last7Days: {
        shown: weekShown,
        accepted: weekAccepted,
        wordsSaved: weekWords,
        charsSaved: weekChars,
        acceptanceRate: weekShown > 0 ? Math.round((weekAccepted / weekShown) * 100) : 0,
        daily: weekRows.map((r) => ({
          day: r.day,
          shown: r.shown,
          accepted: r.accepted,
          wordsSaved: r.words_saved,
          charsSaved: r.chars_saved,
          avgLatencyMs: Math.round(r.avg_latency ?? 0),
        })),
      },
      allTime: {
        shown: allRow.shown,
        accepted: allRow.accepted,
        wordsSaved: allRow.words_saved,
        charsSaved: allRow.chars_saved,
        acceptanceRate: allRow.shown > 0 ? Math.round((allRow.accepted / allRow.shown) * 100) : 0,
      },
      latency: {
        p50Ms: percentile(sortedLatencies, 50),
        p95Ms: percentile(sortedLatencies, 95),
        sampleCount: sortedLatencies.length,
      },
    };
  }

  /** Today's drop reasons, streaming latency, and per-app acceptance. No text is stored. */
  getDiagnosticsSummary(): DiagnosticsSummary {
    const startOfToday = new Date();
    startOfToday.setHours(0, 0, 0, 0);
    const todayTs = startOfToday.getTime();
    const weekTs = todayTs - 6 * 24 * 60 * 60 * 1000;

    const dropRows = this.db
      .prepare(
        `SELECT COALESCE(reason, 'unknown') AS reason, COUNT(*) AS count
         FROM events
         WHERE type = 'dropped' AND ts >= ?
         GROUP BY reason
         ORDER BY count DESC`,
      )
      .all(todayTs) as Array<{ reason: string; count: number }>;

    const ttftRows = this.db
      .prepare(
        `SELECT ttft_ms
         FROM events
         WHERE ttft_ms IS NOT NULL AND ttft_ms > 0
         ORDER BY ts DESC
         LIMIT 500`,
      )
      .all() as Array<{ ttft_ms: number }>;
    const sortedTtft = ttftRows.map((r) => r.ttft_ms).sort((a, b) => a - b);

    const latencyRows = this.db
      .prepare(
        `SELECT latency_ms
         FROM events
         WHERE latency_ms IS NOT NULL AND latency_ms > 0
         ORDER BY ts DESC
         LIMIT 500`,
      )
      .all() as Array<{ latency_ms: number }>;
    const sortedLatency = latencyRows.map((r) => r.latency_ms).sort((a, b) => a - b);

    const appRows = this.db
      .prepare(
        `SELECT bundle_id,
                SUM(CASE WHEN type = 'shown' THEN 1 ELSE 0 END) AS shown,
                SUM(CASE WHEN type IN ('accept_word','accept_all','accept_alt','typo_fix','emoji') THEN 1 ELSE 0 END) AS accepted,
                SUM(CASE WHEN type = 'typed_over' THEN 1 ELSE 0 END) AS typed_over
         FROM events
         WHERE ts >= ?
         GROUP BY bundle_id
         ORDER BY shown DESC`,
      )
      .all(weekTs) as Array<{
      bundle_id: string | null;
      shown: number;
      accepted: number;
      typed_over: number;
    }>;

    return {
      todayDrops: dropRows,
      ttft: {
        p50Ms: percentile(sortedTtft, 50),
        p95Ms: percentile(sortedTtft, 95),
        sampleCount: sortedTtft.length,
      },
      latency: {
        p50Ms: percentile(sortedLatency, 50),
        p95Ms: percentile(sortedLatency, 95),
        sampleCount: sortedLatency.length,
      },
      perApp: appRows.map((row) => ({
        bundleId: row.bundle_id ?? '',
        shown: row.shown,
        accepted: row.accepted,
        typedOver: row.typed_over,
        acceptanceRate: row.shown > 0 ? Math.round((row.accepted / row.shown) * 100) : 0,
      })),
    };
  }
}
