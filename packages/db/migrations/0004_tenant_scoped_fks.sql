-- FK checks bypass RLS, so a tenant could reference another tenant's row by id.
-- Fix: every tenant table gets UNIQUE (org_id, id); every FK between tenant tables
-- gets a composite (org_id, col) -> (org_id, id) twin, so cross-tenant references fail.
DO $$
DECLARE r record; t text;
BEGIN
  FOR t IN
    SELECT c.table_name FROM information_schema.columns c
    JOIN information_schema.columns i ON i.table_name = c.table_name AND i.column_name = 'id' AND i.table_schema = 'public'
    WHERE c.table_schema = 'public' AND c.column_name = 'org_id'
  LOOP
    EXECUTE format('ALTER TABLE %I ADD CONSTRAINT %I UNIQUE (org_id, id)', t, t || '_org_id_uk');
  END LOOP;

  FOR r IN
    SELECT con.conrelid::regclass::text AS child, att.attname AS col, con.confrelid::regclass::text AS parent
    FROM pg_constraint con
    JOIN pg_attribute att ON att.attrelid = con.conrelid AND att.attnum = con.conkey[1]
    WHERE con.contype = 'f' AND array_length(con.conkey, 1) = 1 AND att.attname <> 'org_id'
      AND EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name = con.conrelid::regclass::text AND column_name = 'org_id')
      AND EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name = con.confrelid::regclass::text AND column_name = 'org_id')
  LOOP
    EXECUTE format('ALTER TABLE %I ADD CONSTRAINT %I FOREIGN KEY (org_id, %I) REFERENCES %I (org_id, id)',
      r.child, left(r.child || '_' || r.col || '_tenant_fk', 63), r.col, r.parent);
  END LOOP;
END $$;
