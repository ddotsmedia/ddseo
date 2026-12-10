-- Additive: why a crawl run was marked failed (e.g. stuck in running).
ALTER TABLE crawl_runs ADD COLUMN IF NOT EXISTS failure_reason text;
