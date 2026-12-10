#!/usr/bin/env bash
# Best-effort: writes host status for the admin System page into the ddseo DB (admin_settings.system_snapshot, merged). ddseo-* containers and the ddseo database only. Never fails the caller.
# usage: record-status.sh deploy '{"result":"ok","tag":"abc"}' | backup '{...}' | restoreDrill '{...}' | containers
set +e
key=${1:-containers}; json=${2:-}
if [ "$key" = containers ]; then
  json=$(docker stats --no-stream --format '{"name":"{{.Name}}","cpu":"{{.CPUPerc}}","mem":"{{.MemUsage}}"}' $(docker ps --filter name=^ddseo- --format '{{.Names}}') 2>/dev/null | paste -sd, -)
  json="[$json]"
fi
[ -n "$json" ] || exit 0
tag=$(grep -E '^DDSEO_TAG=' "${DDSEO_ENV_FILE:-/opt/ddseo/.env}" 2>/dev/null | cut -d= -f2)
docker exec -i ddseo-postgres psql -U postgres -d ddseo -v k="$key" -v j="$json" -v rel="${tag:-}" -q <<'SQL' >/dev/null 2>&1
INSERT INTO admin_settings (key, value) VALUES ('system_snapshot', jsonb_build_object(:'k', :'j'::jsonb, 'release', :'rel'))
ON CONFLICT (key) DO UPDATE SET value = admin_settings.value || EXCLUDED.value, updated_at = now();
SQL
exit 0
