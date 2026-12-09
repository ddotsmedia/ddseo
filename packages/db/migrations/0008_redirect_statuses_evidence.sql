-- Additive: redirect hop statuses (302/307 history) and stored HTML evidence references (sha256 + expiry).
ALTER TABLE crawl_pages
  ADD COLUMN redirect_statuses int[] NOT NULL DEFAULT '{}',
  ADD COLUMN evidence_key text,
  ADD COLUMN evidence_sha256 text,
  ADD COLUMN evidence_bytes int,
  ADD COLUMN evidence_expires_at timestamptz;
CREATE INDEX crawl_pages_evidence_expiry_idx ON crawl_pages (evidence_expires_at) WHERE evidence_key IS NOT NULL;
