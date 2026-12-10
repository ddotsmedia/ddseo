#!/usr/bin/env bash
# Runs ON THE VPS as ddseo-deploy, started by the forced command (`deploy <sha>`). DDSEO only: compose project "ddseo", /opt/ddseo, one nginx file.
# stdin: line 1 = ghcr user, line 2 = ghcr token (pull auth for this run only; logged out at the end).
# Output goes to the public Actions log: counts/codes only. Site names/details go to /opt/ddseo/logs (private).
set -uo pipefail
SHA=${1:?sha}; TAG=${SHA:0:7}
D=/opt/ddseo; cd "$D"
export DOCKER_CONFIG=$D/.docker; mkdir -p "$DOCKER_CONFIG" logs
TS=$(date -u +%Y%m%dT%H%M%SZ); LOG=$D/logs/deploy-$TS.log
IFS= read -r GH_USER || true; IFS= read -r GH_TOKEN || true; IFS= read -r DRILL || true  # line 3 (optional): "drill" forces a postcheck failure
IFS= read -r MODE || true   # line 4 (optional): "rollback" = redeploy the previous tag; the load guard (going-forward only) is skipped
[ "${DRILL:-}" = drill ] || DRILL=""
[ "${MODE:-}" = rollback ] || MODE=""
exec </dev/null
C="docker compose -p ddseo"
NGX="sudo -n /usr/local/sbin/ddseo-nginx-install"
say() { echo "$*"; }
priv() { echo "$*" >> "$LOG"; }

sites() { # "host code" per enabled nginx site (excluding ddseo); parallel, 15s cap
  cat /etc/nginx/sites-enabled/* /etc/nginx/conf.d/*.conf 2>/dev/null | sed 's/#.*//' | grep -E '^\s*server_name' \
    | sed 's/server_name//;s/;//' | tr -s ' \t' '\n' | grep -E '^[A-Za-z0-9][A-Za-z0-9.-]*\.[A-Za-z]{2,}$' | grep -v 'ddotsseo\.com' | sort -u \
    | xargs -r -P8 -I{} sh -c 'echo "{} $(curl -s -o /dev/null -w "%{http_code}" --max-time 15 https://{}/ || echo 000)"' | sort
}
compare_sites() { # $1 = baseline file; prints changed count; details to private log
  sites > "$D/logs/post-sites-$TS.txt"
  local changed=0 h c0 c1
  while read -r h c0; do
    c1=$(grep -m1 "^$h " "$D/logs/post-sites-$TS.txt" | cut -d' ' -f2)
    if [ "$c0" != "$c1" ]; then
      sleep 5; c1=$(curl -s -o /dev/null -w '%{http_code}' --max-time 15 "https://$h/" || echo 000)
      [ "$c0" = "$c1" ] || { changed=$((changed+1)); priv "SITE CHANGED $h $c0 -> $c1"; }
    fi
  done < "$1"
  say "sites: $(wc -l < "$1") checked, $changed changed"
  [ "$changed" -eq 0 ]
}
set_tag() { if grep -q '^DDSEO_TAG=' .env; then sed -i "s/^DDSEO_TAG=.*/DDSEO_TAG=$1/" .env; else echo "DDSEO_TAG=$1" >> .env; fi; }
public_ok() {
  [ "$(curl -sL -o /dev/null -w '%{http_code}' --max-time 20 https://ddotsseo.com/)" = 200 ] && [ "$(curl -s -o /dev/null -w '%{http_code}' --max-time 20 https://ddotsseo.com/api/health)" = 200 ]
}
finish_logout() { docker logout ghcr.io >/dev/null 2>&1 || true; rm -f "$DOCKER_CONFIG/config.json"; }

rollback() {
  [ -n "$DRILL" ] && say "DRILL: forced postcheck failure; exercising the automatic rollback (not a real failure)"
  say "ROLLBACK: $1 failed; DDSEO only"
  local ok=0
  if [ -n "${PREV:-}" ] && [ "$PREV" != "$TAG" ]; then
    say "redeploying previous tag $PREV"
    set_tag "$PREV"; [ -f docker-compose.yml.prev ] && cp docker-compose.yml.prev docker-compose.yml
    $NGX restore || true
    if $C up -d api web worker && env -u PRE_LOAD15 bash release/infra/scripts/postcheck.sh; then ok=1; fi
  fi
  if [ "$ok" -ne 1 ]; then
    say "previous tag unavailable or unhealthy: stopping only ddseo containers and removing only the ddseo nginx file"
    $C stop || true; $C rm -f || true      # containers only; volumes are never removed
    $NGX remove || true
  fi
  say "re-verifying other sites"
  compare_sites "$D/logs/pre-sites-$TS.txt" || say "WARNING: other sites differ from the pre-deploy snapshot (see server log)"
  finish_logout
  say "RESULT: rolled back ($([ $ok -eq 1 ] && echo "to $PREV" || echo "ddseo stopped")); run FAILED$([ -n "$DRILL" ] && echo " (DRILL: expected failure)")"
  exit 1
}

# Old DDSEO image tags pile up on the shared disk (each deploy pulls ~3 images). Before the disk guard runs, remove ONLY ghcr.io/ddotsmedia/ddseo-{api,web,worker}:<7-hex> tags
# that are neither the live tag, the previous tag (rollback target) nor the new tag. No prune, no -f, nothing of other projects; an image in use is refused by docker itself.
trim_old_images() {
  local keep_cur keep_prev n=0 img
  keep_cur=$(cat RELEASE 2>/dev/null | tr -dc '0-9a-f'); keep_prev=$(cat RELEASE.prev 2>/dev/null | tr -dc '0-9a-f')
  for img in $(docker images --format '{{.Repository}}:{{.Tag}}' | grep -E '^ghcr.io/ddotsmedia/ddseo-(api|web|worker):[0-9a-f]{7}$'); do
    case "${img##*:}" in "$TAG"|"$keep_cur"|"$keep_prev") continue ;; esac
    docker image rm "$img" >/dev/null 2>&1 && n=$((n+1))
  done
  say "old ddseo image tags removed: $n (kept: new, live, previous)"
}
# Free disk of the filesystem Docker uses, and the sizes of the DDSEO images (public log: numbers only, no other project names).
disk_report() {
  local free; free=$(df -BG --output=avail "$D" 2>/dev/null | tail -1 | tr -dc '0-9')
  say "disk ($1): ${free:-?} GB free"
  docker images --format '{{.Repository}}:{{.Tag}} {{.Size}}' 2>/dev/null | grep -E '^ghcr.io/ddotsmedia/ddseo-(api|web|worker):' | sed 's#^ghcr.io/ddotsmedia/##' | sort | while read -r l; do say "image ($1): $l"; done
}
say "== preflight snapshot"
sites > "$D/logs/pre-sites-$TS.txt"; say "sites: $(wc -l < "$D/logs/pre-sites-$TS.txt") enabled, $(awk '$2!=200' "$D/logs/pre-sites-$TS.txt" | wc -l) not 200 (baseline)"
{ docker ps -a --format '{{.Names}} {{.Status}} {{.Ports}}'; ss -ltn; ls /etc/nginx/sites-enabled; cut -d' ' -f1-3 /proc/loadavg; } > "$D/logs/pre-docker-$TS.txt" 2>&1
say "containers: $(docker ps -q | wc -l) running; load: $(cut -d' ' -f1-3 /proc/loadavg)"
trim_old_images
disk_report "before deploy"
if [ -n "$MODE" ]; then
  say "ROLLBACK MODE: load guards skipped (they only apply when going forward); disk, port and reference-site checks still run"
  SKIP_LOAD_GUARD=1 bash release/infra/scripts/preflight.sh || { say "ABORT in preflight; nothing was changed"; exit 1; }
  PRE_LOAD15=""; unset PRE_LOAD15
else
  bash release/infra/scripts/preflight.sh || { say "ABORT in preflight; nothing was changed"; exit 1; }
  PRE_LOAD15=$(cut -d' ' -f3 /proc/loadavg); export PRE_LOAD15
fi
PREV=$(grep -E '^DDSEO_TAG=' .env | cut -d= -f2 || true)
say "previous tag: ${PREV:-none}; new tag: $TAG"
if [ -n "$DRILL" ] && { [ -z "${PREV:-}" ] || [ "$PREV" = "$TAG" ]; }; then say "DRILL ABORT: needs a live tag different from $TAG; nothing was changed"; finish_logout; exit 1; fi

[ -f docker-compose.yml ] && cp docker-compose.yml docker-compose.yml.prev
cp release/infra/compose/prod.yml docker-compose.yml
set_tag "$TAG"
printf '%s' "$GH_TOKEN" | docker login ghcr.io -u "$GH_USER" --password-stdin >/dev/null 2>&1 || rollback "registry login"
say "== pull";       $C pull api web worker || rollback "pull"
say "== data stores"; $C up -d postgres redis || rollback "postgres/redis up"
say "== migrations"; $C run --rm --no-deps api node node_modules/@ddseo/db/dist/migrate.js < /dev/null || rollback "migrations"
say "== up";         $C up -d api web worker || rollback "up"
say "== nginx";      $NGX install || rollback "nginx"
say "== postcheck";  DRILL_FAIL_POSTCHECK=${DRILL:+1} bash release/infra/scripts/postcheck.sh || rollback "postcheck"
public_ok || rollback "public https check"
compare_sites "$D/logs/pre-sites-$TS.txt" || rollback "other sites changed"
echo "$TAG" > RELEASE.new && mv RELEASE.new RELEASE; echo "${PREV:-}" > RELEASE.prev
bash release/infra/scripts/record-status.sh deploy "{\"result\":\"ok\",\"tag\":\"$TAG\",\"at\":\"$(date -u +%FT%TZ)\"}" || true
bash release/infra/scripts/record-status.sh containers || true
disk_report "after deploy"
finish_logout
say "RESULT: DEPLOYED $TAG (load15 before=${PRE_LOAD15:-n/a}, load5 now=$(cut -d' ' -f2 /proc/loadavg))"
