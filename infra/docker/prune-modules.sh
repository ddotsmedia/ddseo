#!/bin/sh
# Shrinks a `pnpm deploy --prod` tree. Removes only things that can never be loaded at runtime:
# source maps, type declarations, docs, and packages that exist solely as auto-installed optional peers (next/react/vite/esbuild/...).
set -eu
D=${1:?dir}
cd "$D"
# optional-peer / build-only packages that pnpm auto-installs; DDSEO never imports them at runtime in this service
for p in ${PRUNE_PKGS:-}; do rm -rf node_modules/.pnpm/$p*; done
find node_modules -type f \( -name '*.map' -o -name '*.d.ts' -o -name '*.d.mts' -o -name '*.d.cts' -o -name '*.ts' -o -name '*.md' -o -name '*.markdown' -o -name '*.tsbuildinfo' \) -delete 2>/dev/null || true
find . -type d \( -name test -o -name tests -o -name __tests__ -o -name docs -o -name example -o -name examples \) -path '*/node_modules/*' -prune -exec rm -rf {} + 2>/dev/null || true
find dist -type f \( -name '*.map' -o -name '*.d.ts' -o -name '*.test.js' \) -delete 2>/dev/null || true
# dangling symlinks left by removed packages
find node_modules -xtype l -delete 2>/dev/null || true
