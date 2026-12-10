#!/usr/bin/env bash
# Installs ONLY the DDSEO nginx file, tests, reloads on success. Never restarts nginx.
# On test failure removes/restores only the file we just touched and exits non-zero.
set -euo pipefail
SRC_DIR=${1:-/opt/ddseo/release/infra/nginx}
NAME=ddotsseo.com.conf
SUDO=""; [ "$(id -u)" = "0" ] || SUDO="sudo -n"
if [ -d /etc/nginx/sites-available ] && [ -d /etc/nginx/sites-enabled ]; then
  DEST=/etc/nginx/sites-available/$NAME; LINK=/etc/nginx/sites-enabled/$NAME
else
  DEST=/etc/nginx/conf.d/$NAME; LINK=""
fi
SRC=$SRC_DIR/$NAME
if [ ! -f /etc/letsencrypt/live/ddotsseo.com/fullchain.pem ]; then echo "no certificate yet: installing HTTP-only bootstrap"; SRC=$SRC_DIR/ddotsseo.com.bootstrap.conf
elif [ ! -f /etc/letsencrypt/live/admin.ddotsseo.com/fullchain.pem ]; then echo "no admin certificate yet: installing stage file"; SRC=$SRC_DIR/ddotsseo.com.stage.conf; fi
$SUDO mkdir -p /var/www/ddseo-acme
BAK=""; [ -f "$DEST" ] && { BAK=$(mktemp); $SUDO cp "$DEST" "$BAK"; }
$SUDO cp "$SRC" "$DEST"
[ -z "$LINK" ] || $SUDO ln -sfn "$DEST" "$LINK"
if $SUDO nginx -t; then
  $SUDO systemctl reload nginx
  echo "nginx reloaded with $(basename "$SRC")"
else
  echo "nginx -t failed: removing only our file"
  if [ -n "$BAK" ]; then $SUDO cp "$BAK" "$DEST"; else $SUDO rm -f "$DEST"; [ -z "$LINK" ] || $SUDO rm -f "$LINK"; fi
  exit 1
fi
