-- Additive: per-page signals the S2 rules read (rebuilt as PageRecord.signals / botMetaRobots / securityHeaders).
ALTER TABLE crawl_pages
  ADD COLUMN page_signals jsonb NOT NULL DEFAULT '{}'::jsonb,
  ADD COLUMN bot_meta_robots jsonb NOT NULL DEFAULT '{}'::jsonb,
  ADD COLUMN security_headers jsonb NOT NULL DEFAULT '{}'::jsonb;
