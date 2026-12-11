# DDSEO deploy

Deploys run from GitHub Actions (`.github/workflows/deploy.yml`): automatically after CI passes on main, or manually (workflow_dispatch). See CLAUDE.md "Deploy channel - implementation" for the SSH user, forced command and nginx rule. The `confirm_audit_go` input and `VPS_PORT`/`REFERENCE_SITES` secrets described below are obsolete (reference sites are read from /opt/ddseo/REFERENCE_SITES on the server; host key is pinned in `VPS_KNOWN_HOSTS`). It touches the DDSEO compose project (`-p ddseo`), `/opt/ddseo` and one nginx file. Nothing else.

## (a) GitHub Secrets and Variables

Secrets (repo > Settings > Secrets and variables > Actions):

| Name | What |
| --- | --- |
| `VPS_HOST` | Server IP or hostname |
| `VPS_USER` | SSH user that may run docker and (`sudo -n`) write one nginx file, run `nginx -t`, reload nginx |
| `VPS_SSH_KEY` | Private deploy key (its public half in the server user's authorized_keys) |
| `VPS_PORT` | Optional, default 22 |
| `REFERENCE_SITES` | Space-separated URLs of 5 other sites on the server that must answer 200 before and after deploy. Never committed. |

Variables:

| Name | What |
| --- | --- |
| `NEXT_PUBLIC_TURNSTILE_SITE_KEY` | Optional Cloudflare Turnstile site key (public, baked into the web image) |

`GITHUB_TOKEN` is automatic (pushes images to ghcr.io/ddotsmedia/ddseo-{api,web,worker}; the packages must be visible to that token when the server pulls).

Application keys (Resend, Google, DataForSEO, Anthropic, R2, Turnstile secret) live only in the server `/opt/ddseo/.env`; see `.env.production.example` for every variable, where to get it and whether it is optional.

## (b) Owner checklist

1. DNS: A records `ddotsseo.com` and `www.ddotsseo.com` to the server IP. Wait for propagation.
2. On the server: `sudo mkdir -p /opt/ddseo/release && sudo chown -R <deploy user> /opt/ddseo`.
3. Create `/opt/ddseo/.env` from `.env.production.example` (fill REQUIRED values; generate secrets with `openssl rand -hex 24` for passwords and `openssl rand -hex 32` for `TOKEN_ENC_KEY` and `BETTER_AUTH_SECRET`), then `chmod 600 /opt/ddseo/.env`. Leave `DDSEO_TAG` empty; the workflow sets it.
4. Add the GitHub Secrets and Variable above.
5. Open `docs/vps-audit-*.md`. Continue only if it says GO.
6. Actions > deploy > Run workflow, `confirm_audit_go` = `GO`. The first run installs an HTTP-only nginx file (no certificate yet) and deploys the stack.
7. Issue the certificate once (webroot is created by the deploy):
   `sudo certbot certonly --webroot -w /var/www/ddseo-acme -d ddotsseo.com -d www.ddotsseo.com`
8. Run the workflow again (`GO`). With the certificate present it installs the full HTTPS config (apex canonical, www redirects, HSTS), runs `nginx -t` and reloads. certbot renewals reload nginx through its normal hook.
9a. Admin host (admin.ddotsseo.com, the only host of the admin panel): A record to the server, deploy once (the stage nginx file serves it on port 80), then `sudo certbot certonly --webroot -w /var/www/ddseo-acme -d admin.ddotsseo.com` (that name only), then deploy again (full file with TLS). ADMIN_HOST is set in prod.yml. `ddseo-nginx-install` picks bootstrap, stage or full by which certificates exist.
9. Post-deploy checks: `https://ddotsseo.com/` loads, `https://ddotsseo.com/api/health` returns `{"ok":true}`, `http://` and `www` redirect to the apex, sign up works, and the 5 reference sites still answer 200. Then make the repo private if planned.

## (c) Rollback

Automatic: if any step after preflight fails (pull, migrate, up, postcheck incl. 5-min load above pre-deploy 15-min load + 1), the workflow stops and removes only the ddseo containers (never volumes), removes only the ddseo nginx file, runs `nginx -t` and reloads nginx, then re-checks the reference sites. No exceptions.

Manual, on the server:
```
cd /opt/ddseo
sed -i 's/^DDSEO_TAG=.*/DDSEO_TAG=<previous sha>/' .env
docker compose -p ddseo up -d api web worker
```
Migrations are additive only, so older images keep working against the migrated database. Never use `down -v`, prune commands, pm2 or restart-all.

## (d) Fallback server (srv1778407)

Same workflow, only the `VPS_HOST` (and, if needed, `VPS_USER`, `VPS_SSH_KEY`, `VPS_PORT`, `REFERENCE_SITES`) secrets change. Ports 3040/3041 and the `ddseo_*` names must be re-audited there first (read-only audit, `docs/vps-audit-*.md` equivalent) before running with `confirm_audit_go=GO`. Repeat steps 1-3 and 7 for that host. No other files change.

## Dry run (local, this PC)

2026-12-10. Images built with `docker build -f infra/docker/Dockerfile.<svc> -t ghcr.io/ddotsmedia/ddseo-<svc>:ddseo-local .`
Host ports 3040/3041 were free (no other container published them). Stack started with `docker compose -p ddseo -f infra/compose/prod.yml --env-file .env.production.local up -d` (gitignored file, throwaway random values; DDSEO_ENV_FILE/DDSEO_DBINIT/DDSEO_SQL point at the repo copies).

| Item | Result |
| --- | --- |
| Image sizes (uncompressed) | api 1.06 GB, web 337 MB, worker 1.92 GB (includes Chromium) |
| Migrations (`run --rm --no-deps api node node_modules/@ddseo/db/dist/migrate.js`) | all applied (0001..0029) |
| Health | postgres, redis, api, web, worker all `running healthy` |
| `curl http://127.0.0.1:3041/api/health` | 200 `{"ok":true}` |
| `curl http://127.0.0.1:3040/` | 200 directly (clean URLs: public home at `/`, no locale redirect) |
| Published ports | only `127.0.0.1:3040->3000` (web) and `127.0.0.1:3041->3001` (api); postgres/redis/worker unpublished |
| Chromium in worker | present in `/ms-playwright`, process runs as non-root `node` |
| Teardown | `docker compose -p ddseo down` (no `-v`); volumes `ddseo_pg`, `ddseo_redis` left in place |

Notes: the web image bakes `API_INTERNAL_URL=http://api:3001` at build time (Next rewrites are compiled in).

## First production deploy (2026-12-10, owner override)

Done from the owner PC over SSH instead of deploy.yml (owner authorised this once; the Phase 0 load NO-GO was overridden, see REQUIREMENTS.md). Images were built locally and loaded with `docker save | gzip | ssh ... docker load` (tag = short git SHA). Light mode: caps in `infra/compose/prod.yml`, `DDSEO_SCHEDULERS=off` and `CRAWL_MAX_PAGES=200` in the server `.env`. Same-run order: preflight, compose up, migrations, HTTP-only nginx file, certbot webroot for apex + www, full HTTPS file, `nginx -t`, reload, postcheck. Detailed server output is in `docs/private/` (not committed). To turn schedulers on later set `DDSEO_SCHEDULERS=on` in `/opt/ddseo/.env` and `docker compose -p ddseo up -d api`.

Server notes learned in the first deploy: Docker here is the snap build; its daemon cannot bind-mount paths under /opt, so `db-init.sh` and `sql/` live in `/home/ddseo-init` (`DDSEO_DBINIT`, `DDSEO_SQL` in the server `.env`). `no-new-privileges` is not used (snap AppArmor makes every exec fail with it). Update `/home/ddseo-init` whenever `db-init.sh` or `00_roles.sql` changes.

## (c2) Rollback drill (workflow_dispatch)

Actions > deploy > Run workflow with `drill_fail_postcheck` = true (or `gh workflow run deploy.yml --ref main -f drill_fail_postcheck=true`). Everything runs for real (build, pull, migrate, up, nginx); postcheck then runs all its checks and fails on purpose (`DRILL_FAIL_POSTCHECK`), which triggers the normal automatic rollback to the previous tag. The flag travels as an optional third stdin line to `remote-deploy.sh` (the root-owned forced command is unchanged). Ignored on workflow_run triggers. The drill aborts without changes if the live tag equals the SHA being deployed (rollback would have nothing to restore), so run it on a SHA newer than the live one (dispatch right after pushing, before the push's own auto-deploy).

Drill result 2026-12-10 (run 48591308392, SHA 509b0b9, live before: 7b0bf2c): build, pull, migrations ("up to date"), up all real; postcheck ran all checks (5 reference sites 200, load5 4.46 <= 4.53) then failed on purpose. Automatic rollback restored 7b0bf2c (nginx: nothing to restore, no nginx change needed), re-verification POSTCHECK OK, 66 other sites checked / 0 changed, run ended failed with "(DRILL: expected failure)". Afterwards https://ddotsseo.com/ 307 (to /en) and /api/health 200; RELEASE unchanged (written only on success). Note: the preceding normal deploy of dc81dd1 was itself rolled back by the load guard (load5 4.33 > pre-deploy load15 + 1 = 4.3), also restoring 7b0bf2c cleanly; the guard is tight on this busy host.

## (c3) Post-deploy navigation smoke (2026-12-10)

After the deploy step the workflow runs `infra/scripts/nav-smoke.mjs` on the GitHub runner against https://ddotsseo.com as the internal Smoke user (GitHub secrets `SMOKE_EMAIL` / `SMOKE_PASSWORD`; the account is a normal non-admin user in an org named Smoke with one project named Smoke, listed in `internal_accounts` so admin stats and lists skip it). For en and ar, desktop and mobile (hamburger menu) it clicks every sidebar link (`aside nav a`, or the menu on mobile) and requires: URL changes within 10 s, `main` visible, no `pageerror` or `console.error`, no HTTP >= 400 on `/_next/` or `?_rsc=` requests, and `elementFromPoint` at the link centre is the link. It also clicks the project switcher and the language toggle and times `/api/orgs`, `/api/projects`, `/api/account/status` (each must answer in under 2 s).

- The deploy is declared successful only if the smoke passes. On failure the next workflow step redeploys the tag that was live before (found with `ssh vps status` before the upload) through the same forced command (`deploy <previous-sha>`: preflight, pull, up, postcheck, other-sites comparison, DDSEO only), then fails the run. No wrapper change was needed (nothing new on the server).
- Drill: Actions > deploy > Run workflow with `drill_fail_smoke` = true makes the smoke fail on purpose (`SMOKE_FORCE_FAIL=1`) after the real checks, to exercise the rollback. Do not run it unless asked.
- Local run: `BASE=http://localhost:3010 SMOKE_EMAIL=smoke@ddseo.local SMOKE_PASSWORD='Smoke12345!' node infra/scripts/nav-smoke.mjs` (after `pnpm local`, the e2e seed creates that user). `SMOKE_ONLY=ar/mobile` limits the run to one combination.
- The Smoke credentials exist only in GitHub secrets. If the account is lost, create it again through the normal sign-up, make a Smoke org and project, redeem a key, and update the two secrets.

## (c4) Disk guard and old image tags (2026-12-10)
Preflight aborts below 20 GB free (MIN_FREE_GB). Old DDSEO image tags accumulate with every deploy, so `remote-deploy.sh` now runs `trim_old_images` before the guard: it removes only `ghcr.io/ddotsmedia/ddseo-{api,web,worker}:<7-hex>` tags other than the new tag, the live tag and the previous tag (rollback target). No prune, no `-f`, nothing of other projects; an image in use is refused by docker. The log prints the count only. If the disk is still below 20 GB after this, free space on the host (owner) or lower MIN_FREE_GB deliberately; the guard is not bypassed automatically.

## (c5) Root cause of the dead-looking pages (found by the first navigation smoke, 2026-12-10)
`API_INTERNAL_URL` existed only in the web image BUILD stage. The runtime image had no value, so server-rendered pages called `http://127.0.0.1:3001` inside the web container (connection refused in about 10 ms): every page that loads data on the server rendered its empty state for everyone (project switcher missing, "No projects yet", "API unavailable"), while browser-side calls through nginx worked. Fixed in `infra/docker/Dockerfile.web` (runtime ENV) and `infra/compose/prod.yml` (web environment). `/en/diag` (signed-in) shows what the server can read; the smoke asserts it and the project switcher.

## (c6) Free tier release notes (plan 3A, 2026-12-11)
- Migration 0033 (usage_events, projects verification columns) is additive; older images keep working against it. `REQUIRE_LICENCE` is gone; `FREE_TIER_LIMITS` (default on, `0` = development only) is the only switch. The Smoke account is an internal account: it is never limited and stays out of admin stats. Its workspace and project are unchanged by this release.
- nav-smoke now also loads /onboarding, /plan, the project tool cards, the GEO Competitors tab, /sign-up and the old /licence redirect, and checks `/api/plan`.
- After nav-smoke the workflow runs a dead-click probe (`apps/web/e2e/dead-clicks.mjs`, `LINKS_ONLY=1`, English only): it clicks links and header controls on the live Smoke workspace and never presses buttons in page bodies. It is reported but not gating (`continue-on-error`); make it gating once it has a clean track record.
- The deploy step's output is captured; the job summary lists the free disk and the DDSEO image sizes that `remote-deploy.sh` prints before and after the deploy (`disk (...)` and `image (...)` lines, numbers only).
- Plan 2Y: nav-smoke also visits the public site signed out (en/ar x desktop/mobile): home instant-check field, SEO/AEO/GEO explainer, plan card, 60-second tour, pricing, licence request, the sticky phone bar, text direction, and times `/api/public/plans`. The admin panel is not part of nav-smoke (it lives on the admin host and the Smoke user is not an admin); its journeys are in `apps/web/e2e/easy-site-admin.mjs` (local only).

## (c7) Public site upgrade release notes (plan 2V, 2026-12-11)
Migration 0035 (contact_messages, newsletter_subscribers, status_checks) is additive. New optional env: `PAGESPEED_API_KEY` (free page-speed tool), `CONTACT_TO` (default admin@ddotsseo.com); prod.yml sets `STATUS_WEB_URL=http://web:3000` for the API so the status page samples the web container directly. nav-smoke now also loads the new public pages (how it works, tools, meta preview, sample report, guides, FAQ, contact, status, changelog) for en/ar on desktop and phone. sitemap.xml and robots.txt are served by the web app (nothing changes in nginx); robots.txt on the admin host disallows everything.

## (c8) Image size, labels and retention (2026-12-11)
- Images: api and web run on bare `alpine:3.25` + `libstdc++` + `dumb-init` + ONE stripped node binary copied from the node image (no npm/yarn/corepack/headers); worker runs on `debian:bookworm-slim` + the same stripped node + `playwright-core` + `chromium-headless-shell` only (English locale pak only, no full Chromium, no ffmpeg, no xvfb/mesa, no CJK/emoji fonts; Arabic is covered by DejaVu/FreeFont). App trees come from `pnpm deploy --prod` (api, worker) or Next standalone (web), then `infra/docker/prune-modules.sh` removes source maps, `.d.ts`/`.ts`, markdown and the auto-installed optional peers/toolchain (next, react, vite, esbuild, rollup, lightningcss, sharp...) that the service never loads. `.dockerignore` keeps docs, e2e, extension, markdown out of the context. Measured sizes are in REQUIREMENTS.md (Decisions).
- Every image carries `LABEL org.ddseo=1 org.ddseo.service=<api|web|worker> org.ddseo.revision=<tag>` (workflow passes `--build-arg REVISION=<tag>`). Images built before this label existed carry no label and are never touched by the automatic cleanup (they disappear through the tag retention below as their tags age out).
- Retention: `remote-deploy.sh` runs `trim_old_images` before a deploy (keeps the new tag, the live tag and the `.env` tag) and, after a SUCCESSFUL run (postcheck + public check + other-sites check + the workflow's navigation smoke), the workflow calls the same forced command once more with line 4 = `trim` (`printf '\n\n\ntrim\n' | ssh vps "deploy <sha>"`). Trim mode does nothing but remove old `ghcr.io/ddotsmedia/ddseo-{api,web,worker}:<7-hex>` tags by exact name (`docker image rm repo:tag`, no `-f`, so docker refuses anything a container uses) keeping live (`RELEASE`) + previous (`RELEASE.prev`), then removes dangling images that carry label `org.ddseo=1` by exact image ID. It exits without touching anything unless `RELEASE` equals the SHA (i.e. after a rollback both tags stay). `latest`, other repos and unlabelled `<none>` images are never matched. No prune command exists anywhere. No wrapper change: `deploy <sha>` already runs the script as `ddseo-deploy` (docker group).
- Report lines (public log, numbers only): `disk (...)`, `image (...)`, `ddseo images (...): N unique, total X MB`, `old ddseo image tags removed: N; labelled dangling images removed: M`.

## (c9) Image size gate and schedulers (2026-12-11)
- Gate: `infra/scripts/image-gate.mjs` (tests: `node --test infra/scripts/image-gate.test.mjs`, run by `pnpm test`). deploy.yml builds api, web and worker, then runs the gate on the freshly built images and only then pushes to ghcr. Targets web 180, api 170, worker 540 MB (CI flattened figures) (1 MB = 10^6 bytes; size = the larger of `docker image inspect --format {{.Size}}` and the flattened filesystem from `docker create` + `docker export`, because on the GitHub runner's containerd image store `inspect` reports the COMPRESSED size: first live run showed web 58.8 / api 54.5 / worker 207.1 MB compressed against 238 / 232 / 738 MB shown by the server daemon. The flattened figure carries no filesystem block rounding, so it reads below the server's `docker images` number (local: web 239 MB flat vs 337 MB old build); owner may want to re-baseline targets to the CI figure). Above target: a workflow warning. Above target x1.2 (web 300, api 288, worker 900) or an unmeasurable size: the job fails and nothing is pushed or deployed. The table also goes to the job summary. Dry run: `node infra/scripts/image-gate.mjs --bytes api=232000000 web=238000000 worker=738000000`.
- Schedulers: `infra/compose/prod.yml` sets DDSEO_SCHED_REMINDERS, DDSEO_SCHED_RETENTION and DDSEO_SCHED_STALE to on for the api; the server .env keeps DDSEO_SCHEDULERS=off, so the monitor, competitor sweeps, webhooks, digest, alerts and Sheets export stay off. Scheduled rank/AI collection starts by itself once DFS_LOGIN and DFS_PASSWORD are in the server .env (window 01:00-06:00 Asia/Dubai, load guard SCHED_MAX_LOAD5 default 3.0, 10 projects per 30-minute tick). To disable: DDSEO_SCHED_COLLECT=off.

## (c10) Other-site comparison and baseline (2026-12-11)
- `infra/scripts/site-compare.sh` (tests: `node --test infra/scripts/site-compare.test.mjs`, run by `pnpm test`): after every forward deploy AND every rollback, each site in the preflight snapshot (the FULL list of enabled nginx sites) must still be there with the same status. Missing from the list or a different status (after one 5 s re-check) = CHANGED -> DDSEO-only rollback. The forward log prints `other sites: N checked, M changed`.
- Baseline: `/opt/ddseo/state/sites.baseline` (host + status, mode 600, outside the repo, written by the deploy user only after a deploy whose comparison passed). Each deploy prints the informational line `sites added/removed since last deploy: +N -M`; the host names go only to `/opt/ddseo/logs/deploy-<time>.log` (BASELINE DELTA lines), never to the public Actions log. It never fails a deploy.
