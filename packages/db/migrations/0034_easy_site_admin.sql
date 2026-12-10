-- §2Y easy public site + easy admin: two-step licence request (phone, public status link).
ALTER TABLE licence_requests ADD COLUMN phone text, ADD COLUMN status_token_hash text, ADD COLUMN details_at timestamptz;
CREATE UNIQUE INDEX licence_requests_status_token ON licence_requests (status_token_hash) WHERE status_token_hash IS NOT NULL;
