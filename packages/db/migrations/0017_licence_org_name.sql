-- Additive: organisations is FORCE-RLS, so the global admin list cannot join it; keep the name on the licence at redemption.
ALTER TABLE licences ADD COLUMN org_name text;
