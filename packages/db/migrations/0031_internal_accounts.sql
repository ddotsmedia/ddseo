-- Internal accounts (post-deploy smoke user): excluded from admin stats and lists. Additive only.
-- A workspace is internal when any of its members is an internal account.
CREATE TABLE internal_accounts (
  email text PRIMARY KEY CHECK (email = lower(email)),
  note text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now()
);
INSERT INTO internal_accounts (email, note) VALUES ('smoke@ddotsseo.com', 'post-deploy navigation smoke test') ON CONFLICT DO NOTHING;
GRANT SELECT ON internal_accounts TO ddseo_app;
