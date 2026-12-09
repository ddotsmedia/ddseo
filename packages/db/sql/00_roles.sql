-- Run once as the Postgres superuser: psql -v owner_pw=... -v app_pw=... -f 00_roles.sql
SELECT format('CREATE ROLE ddseo_owner LOGIN PASSWORD %L NOSUPERUSER NOBYPASSRLS', :'owner_pw')
WHERE NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'ddseo_owner') \gexec
SELECT format('CREATE ROLE ddseo_app LOGIN PASSWORD %L NOSUPERUSER NOBYPASSRLS', :'app_pw')
WHERE NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'ddseo_app') \gexec
