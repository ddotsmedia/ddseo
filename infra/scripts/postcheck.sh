#!/usr/bin/env bash
# After deploy: DDSEO containers healthy + reference sites still 200. Non-zero = roll back DDSEO only.
set -euo pipefail
REF_SITES=${REF_SITES:-"https://ddotsmediajobs.com https://ayurconnect.com https://gayathi.ae https://abudhabimalayalees.com https://ddotsmedia.com"}
sleep 20
docker compose -p ddseo ps --format '{{.Name}} {{.State}} {{.Health}}'
bad=$(docker compose -p ddseo ps --format '{{.Name}} {{.State}}' | grep -v ' running' || true)
[ -z "$bad" ] || { echo "FAIL: $bad"; exit 1; }
for s in $REF_SITES; do
  code=$(curl -s -o /dev/null -w '%{http_code}' --max-time 15 "$s" || echo 000)
  echo "ref $s $code"; [ "$code" = "200" ] || { echo "FAIL: $s"; exit 1; }
done
echo "POSTCHECK OK"
