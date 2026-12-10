#!/usr/bin/env bash
# Nightly pg_dump -> R2. Keeps 14 daily + 8 weekly (Sunday). Touches only project ddseo and its own R2 prefix.
# Needs: aws cli on host; env R2_ACCOUNT_ID R2_ACCESS_KEY_ID R2_SECRET_ACCESS_KEY R2_BUCKET. PG_CONTAINER overrides container.
set -euo pipefail
PG_CONTAINER=${PG_CONTAINER:-ddseo-postgres}
: "${R2_ACCOUNT_ID:?}" "${R2_ACCESS_KEY_ID:?}" "${R2_SECRET_ACCESS_KEY:?}" "${R2_BUCKET:?}"
export AWS_ACCESS_KEY_ID=$R2_ACCESS_KEY_ID AWS_SECRET_ACCESS_KEY=$R2_SECRET_ACCESS_KEY AWS_DEFAULT_REGION=auto
EP="https://${R2_ACCOUNT_ID}.r2.cloudflarestorage.com"
today=$(date -u +%F); tmp=$(mktemp)
trap 'rm -f "$tmp"' EXIT
docker exec "$PG_CONTAINER" pg_dump -U postgres -Fc ddseo > "$tmp"
[ -s "$tmp" ] || { echo "ABORT: empty dump"; exit 1; }
aws s3 cp "$tmp" "s3://$R2_BUCKET/backups/daily/ddseo-$today.dump" --endpoint-url "$EP"
[ "$(date -u +%u)" = 7 ] && aws s3 cp "$tmp" "s3://$R2_BUCKET/backups/weekly/ddseo-$today.dump" --endpoint-url "$EP"
prune() { # prefix keep
  aws s3 ls "s3://$R2_BUCKET/backups/$1/" --endpoint-url "$EP" | awk '{print $4}' | sort | head -n -"$2" |
    while read -r k; do [ -n "$k" ] && aws s3 rm "s3://$R2_BUCKET/backups/$1/$k" --endpoint-url "$EP"; done
}
prune daily 14; prune weekly 8
echo "BACKUP OK $today"
bash "$(dirname "$0")/record-status.sh" backup "{\"result\":\"ok\",\"day\":\"$today\"}" || true
