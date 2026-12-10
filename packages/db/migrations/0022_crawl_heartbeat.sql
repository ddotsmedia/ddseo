-- Additive: heartbeat the worker updates on every saved page; a run is "stuck" only when this stops moving.
ALTER TABLE crawl_runs ADD COLUMN IF NOT EXISTS last_progress_at timestamptz;
