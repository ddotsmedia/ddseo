#!/usr/bin/env bash
# After deploy: DDSEO healthy on its two local ports + reference sites still 200. Non-zero = roll back DDSEO only.
set -euo pipefail
[ -n "${REFERENCE_SITES:-}" ] || { [ -f /opt/ddseo/REFERENCE_SITES ] && REFERENCE_SITES=$(tr '\n' ' ' < /opt/ddseo/REFERENCE_SITES); }
: "${REFERENCE_SITES:?REFERENCE_SITES not provided}"
cd "${DDSEO_DIR:-/opt/ddseo}"
# Wait up to ~3 minutes for all ddseo services to be healthy.
for i in $(seq 1 18); do
  bad=$(docker compose -p ddseo ps --format '{{.Name}} {{.State}} {{.Health}}' | grep -v ' running healthy' || true)
  [ -z "$bad" ] && break
  sleep 10
done
docker compose -p ddseo ps --format '{{.Name}} {{.State}} {{.Health}}'
[ -z "$bad" ] || { echo "FAIL: not healthy: $bad"; exit 1; }
[ "$(curl -s -o /dev/null -w '%{http_code}' --max-time 15 http://127.0.0.1:3041/api/health)" = "200" ] || { echo "FAIL: api health"; exit 1; }
[ "$(curl -sL -o /dev/null -w '%{http_code}' --max-time 15 http://127.0.0.1:3040/)" = "200" ] || { echo "FAIL: web"; exit 1; }
for s in $REFERENCE_SITES; do
  code=$(curl -s -o /dev/null -w '%{http_code}' --max-time 15 "$s" || echo 000)
  echo "ref $code"; [ "$code" = "200" ] || { echo "FAIL: reference site answered $code"; exit 1; }
done
echo "POSTCHECK OK"
