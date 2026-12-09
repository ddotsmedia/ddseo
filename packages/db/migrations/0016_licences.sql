-- Additive: launch licence keys (global, not tenant data). Keys are stored as HMAC hashes; the plaintext is shown once at creation.
CREATE TABLE licences (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  key_hash text NOT NULL UNIQUE,
  key_hint text NOT NULL,                       -- last 4 chars, for admin lookup only
  batch text,
  bound_email text,
  bound_domain text,
  status text NOT NULL DEFAULT 'unused' CHECK (status IN ('unused','redeemed','revoked')),
  suspended boolean NOT NULL DEFAULT false,
  duration_days int NOT NULL DEFAULT 90,
  redeemed_by uuid REFERENCES users(id),
  redeemed_org uuid REFERENCES organisations(id),
  redeemed_at timestamptz,
  expires_at timestamptz,
  renewal_requested_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK ((status = 'redeemed') = (redeemed_org IS NOT NULL))
);
CREATE UNIQUE INDEX licences_one_per_org ON licences (redeemed_org) WHERE status = 'redeemed';
GRANT SELECT, INSERT, UPDATE ON licences TO ddseo_app;
