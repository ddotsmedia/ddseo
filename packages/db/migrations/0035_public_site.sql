-- §2V public site: contact messages, double opt-in newsletter, uptime checks. Public, non-tenant tables (no customer workspace data).
CREATE TABLE contact_messages (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL, email text NOT NULL, message text NOT NULL, locale text NOT NULL DEFAULT 'en',
  ip_hash text, created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE newsletter_subscribers (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  email text NOT NULL, email_norm text NOT NULL UNIQUE, locale text NOT NULL DEFAULT 'en',
  token_hash text NOT NULL, confirmed_at timestamptz, unsubscribed_at timestamptz, created_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX newsletter_token ON newsletter_subscribers (token_hash);
CREATE TABLE status_checks (
  id bigserial PRIMARY KEY,
  checked_at timestamptz NOT NULL DEFAULT now(),
  api_ok boolean NOT NULL, db_ok boolean NOT NULL, web_ok boolean, ms integer
);
CREATE INDEX status_checks_at ON status_checks (checked_at DESC);
GRANT SELECT, INSERT ON contact_messages TO ddseo_app;
GRANT SELECT, INSERT, UPDATE ON newsletter_subscribers TO ddseo_app;
GRANT SELECT, INSERT, DELETE ON status_checks TO ddseo_app;
GRANT USAGE ON SEQUENCE status_checks_id_seq TO ddseo_app;
