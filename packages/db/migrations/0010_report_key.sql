-- Additive: where the HTML report snapshot for a crawl run is stored (storage key).
ALTER TABLE crawl_runs ADD COLUMN report_key text;
