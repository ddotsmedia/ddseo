# DDSEO — rules for every Claude Code session

Product: SEO + AI-search intelligence platform (ddotsseo.com). Plan: "DDSEO — Build Plan v2" doc. Blueprint: Search Intelligence Platform Blueprint (27 Nov 2026).

## PROJECT RULE 1 — 100% automation, zero questions, until the project is finished
- Never ask the owner anything. Decide using the plan, docs/RUN.md and this file; record each decision in docs/REQUIREMENTS.md (Decisions).
- Missing credential or external dependency (DataForSEO, Google, Bing, PSI, Resend, R2, Stripe, LLM keys): never stop and never ask. Build against injected fakes/recorded fixtures like the Google work, log the missing key once in docs/BLOCKERS.md, continue with the next task. PDF: render with Playwright (already installed).
- Work task after task from docs/RUN.md, across sprint boundaries, until every task through S9 is done. Never pause to ask "continue?", never offer options, never wait for review between tasks or sprints.
- Never stop for a model switch: run [S] tasks by delegating to the `ddseo-sonnet` subagent (Task tool), then continue in the main session.
- Stop only for: (a) `BLOCKED: ...` that blocks every remaining task, (b) context/session limit, (c) project complete (`DONE: all RUN.md tasks complete`). Update docs/PROGRESS.md before any stop.
- After a stop, the owner types only `continue`.
- The hard rules below still apply.

## PROJECT RULE 2 — minimal Claude tokens across the whole project
- Read only the files the current task needs; never re-read unchanged files; no repo-wide dumps.
- Edit with small diffs; never rewrite whole files to change a few lines.
- Terse output: no summaries of code, no restating tasks, no long explanations. Commit messages one line.
- Run only the tests for packages you changed; the full suite runs once at sprint end.
- Reuse existing patterns (repo.ts, pipeline.ts, rules.ts, migrations) instead of inventing new ones.
- Main session runs on Haiku; [S] tasks go to the ddseo-sonnet subagent automatically.
- No plans or summaries printed before/after tasks; one progress line per task in PROGRESS.md is the only report.
- Never poll deploys (deploy.yml, diag.yml) in a loop: one blocking `gh run watch <id> --exit-status`, then report (owner 2026-12-11).
- Use /compact when context grows; never re-explore the repo after compaction, read PROGRESS.md and the current task only.

## Token budget (owner, 2026-12-11) — applies to main session and every subagent
- Default model Haiku. ddseo-sonnet only for [S] items; split a chunk so only the [S] part runs on Sonnet.
- Search before reading: grep/rg -n for the symbol, then read only the needed line range (offset/limit). Never read a whole file >200 lines, lockfiles, dist/, .next/, logs, or generated code.
- Never paste big outputs into context: pipe tests/builds/logs through `| tail -30` or `grep -E "FAIL|Error|✓ [0-9]+"`; gh logs only via `--log-failed | tail -40`.
- No exploration agents for things a grep answers. No re-reading files you just edited. No re-running passing tests.
- One blocking `gh run watch --exit-status` per deploy; never poll.
- Briefs to subagents ≤ 15 lines: goal, files, done-criteria. Point to RUN.md sections instead of restating them.
- Reports ≤ 12 lines: one status table + one post-check table + blockers. No narration of steps, no code summaries, no "what I will do next" paragraphs.
- If a task is about to exceed ~150k tokens, stop, commit what's green, log the rest in PROGRESS.md, continue in a fresh subagent.

## Models
Haiku: features, rules, tests, migrations, UI. Sonnet: architecture, security/auth, VPS/deploy specs, cryptic failures. Never Opus. State the model at the start of each task.

## Shared VPS safety (srv988590 hosts 30+ live sites) — HARD RULES
- Only `docker compose -p ddseo ...`. Never: `docker system prune`, `docker * prune`, any `pm2` command, `restart all`, `down` on other projects, edits to other projects' files, nginx restart (reload only after `nginx -t`).
- Every server-touching change: blast-radius check (ports via ss/pm2/docker/nginx, shared DB/Redis) + preflight.sh before + postcheck.sh after.
- Deploy only through .github/workflows/deploy.yml (manual, requires Phase 0 audit GO).
- A failed post-check (including load above pre-deploy +1) must trigger the DDSEO-only rollback automatically (stop/remove only ddseo containers and the ddseo nginx file, reload nginx, verify other sites) - no exceptions.
- Destructive commands (rm -rf, git reset --hard, git push --force, git clean) need explicit owner confirmation.

## Engineering rules
- Test locally first: `docker compose -f infra/compose/docker-compose.dev.yml up -d`, `pnpm build && pnpm db:migrate && pnpm test`.
- Migrations are additive only (new numbered file in packages/db/migrations). Never edit an applied migration.
- Every tenant table: `org_id`, RLS policy (0002), composite tenant FK (0004 pattern). Add a negative cross-tenant test for every new table/endpoint.
- Runtime DB role `ddseo_app` (not owner). Migrations use `ddseo_owner`.
- Observations: info_class + source + method + status always; non-ok status never carries a value; missing data is never 0.
- Estimates need `methodology`; AI output is class `generated` and links its evidence.
- Metrics are versioned (packages/shared/src/metrics.ts); never silently change a definition — bump the version.
- Provider data obeys `provider_contracts.allowed_outputs`; never expose raw provider rows via export/API.
- Demo/sample data: `is_demo = true` and a visible "Sample data" badge.
- A finding is resolved only when every affected URL and every URL its evidence depends on was re-crawled OK.
- Crawler: never weaken ssrf.ts; `allowLoopbackForTesting` is tests-only.

## Public repo rule (until owner makes it private after first deploy)
- Never commit secrets, keys, tokens, .env files, SSH details, other projects' names/ports, or customer data. Secrets only in GitHub Secrets / server .env.
- Before every push: `git diff --cached` scan for key patterns (sk_, AKIA, BEGIN PRIVATE KEY, password=, token=); detailed server output stays in docs/private/ (gitignored).

## Owner testing guide
- Keep docs/TESTING.md current: after each task that adds a visible feature, append a numbered manual test (page URL on http://localhost:3010, what to click, what the owner should see, which key it needs or "works without keys"). Mark features that run on stubs as "stub data until <KEY> is added".

## Build-all mode (owner, 2026-12-10)
- Build every remaining RUN.md task through S9 (incl. plan §2Q, docs/PILLARS.md) without pausing for owner review; owner tests manually after deploy using docs/TESTING.md.
- Keep automated tests per package; run the full pnpm test once at the end of each sprint and fix failures before moving on.

## Shared VPS protection (owner, 2026-12-10) — 30+ live sites run in Docker on the same server
- Before any server change: snapshot `docker ps -a` (names, status, ports), `ss -ltnp`, `ls /etc/nginx/sites-enabled`, and the HTTP status of EVERY enabled nginx site (not only 5) into docs/private/predeploy-<time>.txt.
- Allowed commands only with `-p ddseo` / names starting `ddseo-`; refuse if a container, network, volume or port name would collide with an existing one.
- Forbidden on the server: any prune, `docker compose down` without `-p ddseo`, `docker restart` of non-ddseo containers, restarting the Docker daemon or nginx, `pm2` anything, `apt upgrade`, firewall/ufw changes, edits to nginx.conf or other sites' files, `certbot --nginx` (use `certbot certonly --webroot -d ddotsseo.com -d www.ddotsseo.com` only), crontab edits outside a ddseo-named entry.
- Resource caps on every ddseo container (CPU + memory) and log rotation; never bind 0.0.0.0 except via nginx.
- Deploy discipline (owner, 2026-12-11): diagnosis agents never push commits or dispatch workflows just for diagnostics; max 1 deploy dispatch per chunk plus 1 retry; if preflight aborts on load (it waits up to 30 min itself) wait 15 min, then ONE retry; never two deploy-producing agents at once.
- After every change: re-check every site from the snapshot; any site whose status changed → immediately roll back DDSEO only, reload nginx, re-check, report. Never "fix" another project.

## Deploy channel (owner, 2026-12-10)
- All future production updates go through GitHub Actions only: push to main → CI (tests) → build images → ghcr.io → deploy job over SSH with a dedicated ddseo deploy key → preflight snapshot of all sites → `docker compose -p ddseo` pull/up → migrations → postcheck (DDSEO + every site + load) → on any failure automatic rollback to the previous image tag (DDSEO only).
- No more manual deploys from the PC (emergency rollback excepted). Deploy jobs run one at a time (concurrency group, no cancel-in-progress). Only pushes to main deploy; pull requests and forks never get secrets.

### Deploy channel - implementation (2026-12-10)
- Workflow: `.github/workflows/deploy.yml` (workflow_run on ci success for main, plus manual workflow_dispatch; concurrency group ddseo-deploy, no cancel). Builds api/web/worker, tags short SHA + latest in ghcr.io/ddotsmedia; uploads release files with `put-release`; runs `infra/scripts/remote-deploy.sh` on the VPS (preflight snapshot of all enabled nginx sites, pull, up, migrations, postcheck, other-site comparison, automatic rollback to the previous tag, DDSEO-only stop as last resort). Deployed tag is in /opt/ddseo/RELEASE (previous in RELEASE.prev).
- Server user `ddseo-deploy`: docker group only, no general sudo, own ed25519 key used only for this repo (GitHub secrets VPS_SSH_KEY, VPS_HOST, VPS_USER, VPS_KNOWN_HOSTS). Its authorized_keys is root-owned: `restrict,command="/usr/local/sbin/ddseo-deploy-shell"`. The wrapper allows only put-release, deploy <sha>, status and `docker compose -p ddseo` (pull/up/ps/stop/rm/run/logs/config/images; no -f/-v/--entrypoint etc.). Sources live in infra/server/ and are installed by root; change them only in an owner-approved root session.
- nginx: one sudoers rule allows only `/usr/local/sbin/ddseo-nginx-install install|restore|remove`. It validates the ddseo file against a directive allowlist (only ddotsseo.com server names, upstreams 3040/3041), runs nginx -t, reloads, restores its previous version on failure. Never restarts nginx.
- ghcr pull: the workflow passes GITHUB_TOKEN on stdin per run; the server logs in into /opt/ddseo/.docker and logs out at the end. No PAT stored.
- The docker group is root-equivalent: the protection is the forced command, the key living only in GitHub Secrets, and the main-only trigger. Do not add commands to the wrapper without owner approval. Actions logs are public: remote-deploy.sh prints only counts/codes, never other sites' names.
- Post-deploy navigation smoke (2026-12-10): after the deploy step the workflow runs infra/scripts/nav-smoke.mjs as the internal Smoke user (secrets SMOKE_EMAIL/SMOKE_PASSWORD, never written to the repo): every sidebar link en/ar x desktop/mobile, project switcher, language toggle, API timings < 2 s. A dead link fails the run and the workflow redeploys the previously live tag (DDSEO only). The Smoke user is in internal_accounts and is excluded from admin stats. Details: docs/DEPLOY.md (c3).
- Emergency manual rollback (root SSH from the owner PC): set DDSEO_TAG in /opt/ddseo/.env to the previous tag, then `docker compose -p ddseo up -d api web worker`.

## Root scope rule (owner, 2026-12-10)
- Root on the server only within an explicit owner authorisation, item by item. Anything not named (extra commands, wider script changes, certbot runs) → stop, print "NEEDS ROOT: <exact command + why>", wait for the owner. Accepted after the fact once (2026-12-10: certbot certonly for admin.ddotsseo.com + installer cert-based file selection); not a precedent.
- Renewals: certbot renew for ddotsseo.com/www/admin must run via the existing system timer only; never edit other sites' certs.

## Docker image size and storage rule (owner, 2026-12-10)
- Keep images small: multi-stage builds, slim/alpine or distroless runtime bases, production deps only (`pnpm deploy --prod`), Next.js `output: standalone`, no dev tools, source maps, test files, caches or .git in images (strict .dockerignore). Target: web < 180 MB, api < 170 MB, worker < 540 MB (CI flattened figures; Playwright/headless Chromium only in the worker; re-baselined 2026-12-11); `infra/scripts/image-gate.mjs` runs in deploy.yml before the push to ghcr: warns above target, fails above target x1.2.
- On the VPS keep at most 2 tags per ddseo image (live, previous; owner 2026-12-11) and label every ddseo image `org.ddseo=1` (only dangling images carrying that label may be removed, by exact ID); prune only ddseo-* images/tags by explicit name after each successful deploy — never `docker image prune`, `docker system prune` or anything touching other projects' images.
- No build on the VPS, no build cache, no image tarballs or dumps left on disk; backups go to R2, not the VPS. Container logs capped (10m x3).
- Preflight: abort if free disk < 20 GB; warn in admin System health below 25 GB; report ddseo image + volume disk use in every deploy report.
