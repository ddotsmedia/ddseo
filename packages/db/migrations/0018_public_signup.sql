-- Additive: public licence requests (verified email, one per email / company domain) and an email outbox. Global tables, no tenant data.
CREATE TABLE licence_requests (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  email text NOT NULL,                  -- as given (lowercased)
  email_norm text NOT NULL,             -- lowercased, +tag removed
  company_domain text,                  -- null for free-mail providers
  company text,
  locale text NOT NULL DEFAULT 'en',
  token_hash text NOT NULL UNIQUE,
  ip_hash text,
  verified_at timestamptz,
  licence_id uuid REFERENCES licences(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL DEFAULT now() + interval '48 hours'
);
-- One issued licence per email and per company domain; unverified requests do not block (they can be re-sent).
CREATE UNIQUE INDEX licence_requests_one_per_email ON licence_requests (email_norm) WHERE licence_id IS NOT NULL;
CREATE UNIQUE INDEX licence_requests_one_per_company ON licence_requests (company_domain) WHERE licence_id IS NOT NULL AND company_domain IS NOT NULL;
CREATE TABLE email_outbox (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  to_email text NOT NULL,
  kind text NOT NULL,                   -- verify | licence | redeemed | reminder_75 | reminder_88 | expired
  subject text NOT NULL,
  body text NOT NULL,
  status text NOT NULL DEFAULT 'queued' CHECK (status IN ('queued','sent','failed','no_provider')),
  dedupe_key text UNIQUE,               -- one reminder per licence and stage
  created_at timestamptz NOT NULL DEFAULT now(),
  sent_at timestamptz
);
GRANT SELECT, INSERT, UPDATE ON licence_requests, email_outbox TO ddseo_app;
