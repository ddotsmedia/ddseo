-- Additive: fields the audit engine needs to rebuild a PageRecord from storage.
ALTER TABLE crawl_pages
  ADD COLUMN final_url text,
  ADD COLUMN x_robots_tag text,
  ADD COLUMN meta_description text,
  ADD COLUMN fetch_error text,
  ADD COLUMN bytes int NOT NULL DEFAULT 0,
  ADD COLUMN sha256 char(64);
ALTER TABLE crawl_runs ADD COLUMN sitemap_urls text[] NOT NULL DEFAULT '{}';
