-- Guard/telemetry columns. Additive only; never edit 001_init.sql on a live DB.
ALTER TABLE events ADD COLUMN reason TEXT;
ALTER TABLE events ADD COLUMN ttft_ms INTEGER;
CREATE INDEX IF NOT EXISTS idx_events_bundle_ts ON events(bundle_id, ts);
