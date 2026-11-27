-- Initial typenflow SQLite schema (PLAN.md Section 10)

CREATE TABLE IF NOT EXISTS settings (
  key        TEXT PRIMARY KEY,
  value      TEXT NOT NULL,
  updated_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS app_rules (
  bundle_id   TEXT PRIMARY KEY,
  name        TEXT,
  mode        TEXT NOT NULL DEFAULT 'auto',
  kind        TEXT,
  record      INTEGER NOT NULL DEFAULT 1,
  updated_at  INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS models (
  id           TEXT PRIMARY KEY,
  engine       TEXT NOT NULL,
  repo         TEXT NOT NULL,
  revision     TEXT,
  path         TEXT,
  bytes_total  INTEGER,
  bytes_done   INTEGER NOT NULL DEFAULT 0,
  status       TEXT NOT NULL,
  error        TEXT,
  installed_at INTEGER
);

CREATE TABLE IF NOT EXISTS model_files (
  model_id  TEXT NOT NULL REFERENCES models(id) ON DELETE CASCADE,
  file      TEXT NOT NULL,
  bytes     INTEGER NOT NULL,
  sha256    TEXT,
  done      INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (model_id, file)
);

CREATE TABLE IF NOT EXISTS events (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  ts          INTEGER NOT NULL,
  bundle_id   TEXT,
  engine      TEXT,
  type        TEXT NOT NULL,
  words       INTEGER NOT NULL DEFAULT 0,
  chars       INTEGER NOT NULL DEFAULT 0,
  latency_ms  INTEGER
);

CREATE INDEX IF NOT EXISTS idx_events_ts ON events(ts);

CREATE TABLE IF NOT EXISTS daily_stats (
  day          TEXT PRIMARY KEY,
  shown        INTEGER NOT NULL DEFAULT 0,
  accepted     INTEGER NOT NULL DEFAULT 0,
  words_saved  INTEGER NOT NULL DEFAULT 0,
  chars_saved  INTEGER NOT NULL DEFAULT 0,
  avg_latency  REAL
);

CREATE TABLE IF NOT EXISTS samples (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  ts          INTEGER NOT NULL,
  bundle_id   TEXT,
  app_kind    TEXT,
  text_enc    BLOB NOT NULL,
  words       INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_samples_kind_ts ON samples(app_kind, ts);

CREATE TABLE IF NOT EXISTS vocab (
  term       TEXT PRIMARY KEY,
  kind       TEXT NOT NULL,
  count      INTEGER NOT NULL DEFAULT 1,
  last_seen  INTEGER NOT NULL,
  pinned     INTEGER NOT NULL DEFAULT 0,
  blocked    INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS snippets (
  trigger  TEXT PRIMARY KEY,
  body     TEXT NOT NULL
);
