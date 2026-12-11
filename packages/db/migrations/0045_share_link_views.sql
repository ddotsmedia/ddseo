-- Share links: access count and last-viewed time only (no IP or visitor data stored).
ALTER TABLE report_share_index ADD COLUMN view_count integer NOT NULL DEFAULT 0, ADD COLUMN last_viewed_at timestamptz;
GRANT UPDATE (view_count, last_viewed_at) ON report_share_index TO ddseo_app;
