#!/usr/bin/env bash
# Read-only checks before any DDSEO deploy. Touches no other project. Exit non-zero = abort deploy.
# REFERENCE_SITES (space-separated URLs) comes from the server environment or file /opt/ddseo/REFERENCE_SITES; never committed.
set -euo pipefail
MIN_FREE_GB=${MIN_FREE_GB:-20}
MAX_LOAD=${MAX_LOAD:-}   # default: number of CPUs
[ -n "${REFERENCE_SITES:-}" ] || { [ -f /opt/ddseo/REFERENCE_SITES ] && REFERENCE_SITES=$(tr '\n' ' ' < /opt/ddseo/REFERENCE_SITES); }
: "${REFERENCE_SITES:?REFERENCE_SITES not provided}"

free_gb=$(df -BG --output=avail / | tail -1 | tr -dc '0-9')
echo "free_disk_gb=$free_gb"
[ "$free_gb" -ge "$MIN_FREE_GB" ] || { echo "ABORT: free disk ${free_gb}GB < ${MIN_FREE_GB}GB"; exit 1; }

# Load gate (owner 2026-12-11): proceed when load5 <= 5.0 AND load1 <= 6.0; otherwise re-check every LOAD_WAIT_INTERVAL_S (180) for up to LOAD_WAIT_MAX_S (1800), then abort with nothing changed.
. "$(dirname "${BASH_SOURCE[0]}")/load-gate.sh"
cpus=$(nproc); waited=0
while :; do
  read -r load1 load5 _ < /proc/loadavg
  echo "load1=$load1 load5=$load5 cpus=$cpus waited=${waited}s"
  case "$(load_decision "$load1" "$load5" "$waited")" in
    proceed) [ -n "${SKIP_LOAD_GUARD:-}" ] && echo "load guard skipped (rollback)"; break ;;
    wait) echo "load high (limits load5<=${MAX_LOAD5:-5.0}, load1<=${MAX_LOAD1:-6.0}); re-checking in ${LOAD_WAIT_INTERVAL_S:-180}s"; sleep "${LOAD_WAIT_INTERVAL_S:-180}"; waited=$((waited + ${LOAD_WAIT_INTERVAL_S:-180})) ;;
    *) echo "ABORT: load1=$load1 load5=$load5 still above limits after ${waited}s"; exit 1 ;;
  esac
done

# Ports 3040/3041 must be free or held by our own ddseo containers.
for p in 3040 3041; do
  if ss -ltn "sport = :$p" | tail -n +2 | grep -q .; then
    own=$(docker ps --filter "name=^ddseo-" --format '{{.Ports}}' | grep -c "127.0.0.1:$p->" || true)
    [ "$own" -ge 1 ] || { echo "ABORT: port $p is in use by something that is not a ddseo container"; exit 1; }
    echo "port $p held by ddseo (ok)"
  else echo "port $p free"; fi
done

# ddseo_net must not belong to another compose project.
if docker network inspect ddseo_net >/dev/null 2>&1; then
  proj=$(docker network inspect ddseo_net --format '{{index .Labels "com.docker.compose.project"}}')
  [ -z "$proj" ] || [ "$proj" = "ddseo" ] || { echo "ABORT: ddseo_net belongs to project $proj"; exit 1; }
fi
# No other project may use our subnet name/volumes.
for v in ddseo_pg ddseo_redis; do
  if docker volume inspect "$v" >/dev/null 2>&1; then
    proj=$(docker volume inspect "$v" --format '{{index .Labels "com.docker.compose.project"}}')
    [ -z "$proj" ] || [ "$proj" = "ddseo" ] || { echo "ABORT: volume $v belongs to project $proj"; exit 1; }
  fi
done

fail=0
for s in $REFERENCE_SITES; do
  code=$(curl -s -o /dev/null -w '%{http_code}' --max-time 15 "$s" || echo 000)
  echo "ref $code"; [ "$code" = "200" ] || fail=1
done
[ $fail -eq 0 ] || { echo "ABORT: a reference site is not 200 BEFORE deploy; investigate separately"; exit 1; }
echo "PREFLIGHT OK"
