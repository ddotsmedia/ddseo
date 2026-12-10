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
- Use /compact when context grows; never re-explore the repo after compaction, read PROGRESS.md and the current task only.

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
- After every change: re-check every site from the snapshot; any site whose status changed → immediately roll back DDSEO only, reload nginx, re-check, report. Never "fix" another project.
