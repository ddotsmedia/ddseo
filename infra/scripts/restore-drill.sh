#!/usr/bin/env bash
# Restore a dump into a scratch DB inside the ddseo postgres container and compare per-table row counts. Usage: restore-drill.sh <dump> [container]
set -euo pipefail
dump=$1; c=${2:-ddseo-postgres}; db=ddseo_drill
q() { docker exec -i "$c" psql -U postgres -d "$1" -Atc "$2"; }
SQL="select string_agg(table_name||'='||(xpath('/row/c/text()',query_to_xml(format('select count(*) as c from public.%I',table_name),false,true,'')))[1]::text, ',' order by table_name) from information_schema.tables where table_schema='public' and table_type='BASE TABLE'"
docker exec "$c" psql -U postgres -d postgres -c "DROP DATABASE IF EXISTS $db" -c "CREATE DATABASE $db" >/dev/null
docker exec -i "$c" pg_restore -U postgres -d "$db" --no-owner < "$dump" >/dev/null 2>&1 || true
a=$(q ddseo "$SQL"); b=$(q "$db" "$SQL")
docker exec "$c" psql -U postgres -d postgres -c "DROP DATABASE $db" >/dev/null
echo "source:   $a"; echo "restored: $b"
if [ -n "$a" ] && [ "$a" = "$b" ]; then echo "DRILL OK"; bash "$(dirname "$0")/record-status.sh" restoreDrill "{\"result\":\"ok\",\"at\":\"$(date -u +%FT%TZ)\"}"; else echo "DRILL FAIL"; bash "$(dirname "$0")/record-status.sh" restoreDrill "{\"result\":\"failed\",\"at\":\"$(date -u +%FT%TZ)\"}"; exit 1; fi
