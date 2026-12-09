-- Additive: record when an expired workspace's data was deleted (30 days after expiry), so the sweep is idempotent.
ALTER TABLE licences ADD COLUMN purged_at timestamptz;
