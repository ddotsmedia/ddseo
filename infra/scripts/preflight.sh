#!/usr/bin/env bash
# Read-only checks before any DDSEO deploy. Touches no other project. Exit non-zero = abort deploy.
set -euo pipefail
MIN_FREE_GB=${MIN_FREE_GB:-25}
REF_SITES=${REF_SITES:-"https://ddotsmediajobs.com https://ayurconnect.com https://gayathi.ae https://abudhabimalayalees.com https://ddotsmedia.com"}
free_gb=$(df -BG --output=avail / | tail -1 | tr -dc '0-9')
echo "free_disk_gb=$free_gb"
[ "$free_gb" -ge "$MIN_FREE_GB" ] || { echo "ABORT: free disk ${free_gb}GB < ${MIN_FREE_GB}GB"; exit 1; }
fail=0
for s in $REF_SITES; do
  code=$(curl -s -o /dev/null -w '%{http_code}' --max-time 15 "$s" || echo 000)
  echo "ref $s $code"; [ "$code" = "200" ] || fail=1
done
[ $fail -eq 0 ] || { echo "ABORT: a reference site is not 200 BEFORE deploy; investigate separately"; exit 1; }
echo "PREFLIGHT OK"
