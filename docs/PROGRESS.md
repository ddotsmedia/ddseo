# Progress (Claude Code updates this; one line per task)
- 2026-11-27 S1: db, crawler, audit-rules, shared, providers, worker, infra — 77 tests green locally.
- 2026-11-27 (Haiku) S0 benchmark CSVs filled: 300 kw, 60 prompts, 30 domains; draft, owner review. GitHub repo/push BLOCKED (see BLOCKERS). S1 CI check not possible until repo exists.
- 2026-11-27 (Sonnet) S2 apps/api: NestJS+Better Auth (email/pw, TOTP), TenantGuard/Roles, /api/health, /api/orgs, /api/projects; migration 0006; 9 API + 9 db tests green locally. Next: API bullet 2 (crawl runs, findings, actions, validations).
- 2026-11-27 (Sonnet) S2 API bullet 2 done: crawl-runs (enqueue), findings (read), actions (create/assign/request-verification), validations; 21 API tests incl. cross-tenant negatives per route. Next: apps/web (Next.js, next-intl en/ar, shadcn).
- 2026-12-09 (chat) RUN.md synced with plan §2F–§2N; VPS audit moved to S3 before first deploy. Next: S2 apps/web (Haiku).
- 2026-12-09 (Haiku) S2 apps/web scaffold: Next 15.3.4 App Router, next-intl en/ar (RTL on ar), Tailwind 4, screens sign-in/Overview/Site Health/Finding detail/Actions, Sample badge; tsc + i18n parity test + next build green. Shared shadcn CLI not used (hand-styled). Remaining S2: Report snapshot v0, AI Readiness checks, rule packs, Dockerfiles, e2e.
- 2026-12-09 (Haiku) S0 git: init, remote origin, pushed main (62afeb3). S1 CI green on GitHub (run 48215422840).
- 2026-12-09 (Haiku) S2 rules: meta-description-missing/duplicate, click-depth-gt-3, orphan-in-sitemap added (pure rules, 5 tests; fixture test lists them as unit-only). audit-rules 19 tests green.
- 2026-12-09 (Haiku) S2 rules batch 2: redirect-loop, sitemap-url-not-200, sitemap-url-noncanonical, hreflang-invalid-code, hreflang-self-reference-missing, hreflang-target-not-ok (pure, synthetic tests). audit-rules tests green.
