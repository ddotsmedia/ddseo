-- Additive: Google connector bookkeeping. Tokens stay AES-256-GCM encrypted in connectors.token_ciphertext.
ALTER TABLE connectors
  ADD COLUMN account_email text,
  ADD COLUMN token_expires_at timestamptz,
  ADD COLUMN last_error text,
  ADD COLUMN revoked_at timestamptz;
-- A selected GSC site / GA4 property belongs to the connector that can read it (composite tenant FK, 0004 pattern).
ALTER TABLE properties
  ADD COLUMN connector_id uuid,
  ADD CONSTRAINT properties_connector_tenant_fk FOREIGN KEY (org_id, connector_id) REFERENCES connectors (org_id, id);
