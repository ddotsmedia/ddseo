# DDSEO requirements log
Updated at every sprint gate. Owner-confirmed requirements override the blueprint.

| Date | Requirement | Source | Status |
| --- | --- | --- | --- |
| 2026-11-27 | Brand DDSEO; domain ddotsseo.com | Owner | Confirmed; DNS checked in Phase 0 |
| 2026-11-27 | Development by Claude Code only | Owner | Confirmed |
| 2026-11-27 | Docker on existing shared VPS; isolated config, containers, networks, storage | Owner | Compose project `ddseo`; go/no-go audit first |
| 2026-11-27 | Review VPS services, routing, ports and resources before deployment | Owner | docs/vps-audit-spec.md |
| 2026-11-27 | MVP first, then expand | Owner | Sprints S0–S8 |
| 2026-11-27 | Real integrations in production; demo data labelled | Owner | `is_demo` + UI badge |
| 2026-11-27 | Providers, credentials, recurring costs documented | Owner | docs/PROVIDERS.md |
| 2026-11-27 | Measurement classes, metric definitions, AI protocol, rights rules, 8 acceptance gates | Blueprint §4, §5, §12 | Adopted |
| 2026-12-01 | 10 product modules: SEO, AEO, GEO, AI Readiness Audit, SXO, Local SEO, Content, Technical Audit, Competitor, Unified Analytics | Owner | Added to plan + RUN.md; Local SEO = new S9; AI Readiness as pass/fail checks, no composite score |
| 2026-12-01 | Third-party platform intelligence (registry, SERP share, AI citation map, link classification, off-site presence, risk flag); no parasite-SEO publishing | Owner + Google spam policy | Plan §2B; RUN.md S4/S5/S6/S7 |
| 2026-12-05 | AIO folded into GEO (brand accuracy, best-X-for-Y prompts, cited-passage finder); zero-click exposure; schema completeness; SXO conversion-readiness; ecommerce checks; journey view | Owner | Plan §2C; RUN.md S2–S7 |
| 2026-12-06 | 7-layer gap fill: keyword mapping/cannibalisation, topic clusters, trends, extra crawl rules, URL Inspection, interstitials, E-E-A-T presence, unlinked mentions, anchor text, reviews, content decay, log files, Clarity, AI Mode, entity recognition, Merchant feed | Owner | Plan §2D; RUN.md S2–S9 |
| 2026-12-06 | Vocabulary check: reputation view (ORM), paid vs organic overlap, KPI targets + action outcome view, RSS/AMP checks; LSI and SMO not built; ASO deferred; GEO = generative, location = Local SEO | Owner | Plan §2E; RUN.md S2–S7 |

## Decisions
| Date | Decision | Why |
| --- | --- | --- |
| 2026-11-27 | DataForSEO = first licensed data source | Pay-as-you-go, in-product use permitted, covers SERP/Labs/AI/backlinks |
| 2026-11-27 | Own HTTP crawler (undici + cheerio) instead of Crawlee for HTTP mode | Per-hop SSRF validation at socket level; Crawlee kept as option for render mode |
| 2026-11-27 | Plain SQL migrations + `pg` (no ORM) | RLS and composite FKs are SQL-native; no binary engine in images |
| 2026-11-27 | Composite tenant FKs on every tenant relation | FK checks bypass RLS (found by test) |
| 2026-11-27 | Findings resolve only with full re-check evidence incl. dependent URLs | Partial crawl wrongly resolved link findings (found by test) |
| 2026-11-27 | Benchmark CSVs seeded from templates (300 kw, 60 prompts, 30 domains), marked draft | Owner data not supplied; rows tagged seed:templated; owner reviews before use |
| 2026-11-27 | Benchmark domains are unverified well-known UAE/GCC brands | Reachability and owner approval pending; small-domain entries missing (see BLOCKERS) |
| 2026-11-27 | Better Auth owns identity tables (session/account/verification/twoFactor) with users shared via modelName; its organization plugin NOT used | Tenancy stays in memberships + RLS (one source of truth) |
| 2026-11-27 | Tenant guard reads untrusted x-org-id and checks membership inside that org RLS context | Non-members get zero rows -> 403; no RLS bypass needed |
| 2026-11-27 | Read-only policies keyed on app.user_id let a user list own orgs/memberships without tenant context | Avoids SECURITY DEFINER/BYPASSRLS; write paths unchanged |
| 2026-11-27 | API never sets findings to resolved; only the worker does, from re-crawl evidence | Enforces "resolved only when every affected + dependent URL re-crawled OK" |
| 2026-11-27 | Action priority derived from finding (severity->urgency, affected/100->scope, detection_confidence, effort s/m/l); businessRelevance defaults 0.5 and is flagged in priority_components.defaulted | Estimate, not measured; PRIORITY_VERSION stored with components |
| 2026-11-27 | request-verification = status awaiting_verification + queued re-crawl of the project (needs a linked finding); restores prior status if enqueue fails | Worker already writes validations on run completion |
| 2026-11-27 | API enqueues to BullMQ queue ddseo-crawl directly (duplicate of worker contract, jobId crawl-<runId>) | apps/worker is not importable as a library |
| 2026-12-09 | apps/web: no standalone output for now | Windows build hits EPERM on standalone symlinks; re-add in Dockerfile task (Linux) | Haiku S2 scaffold
| 2026-12-09 | apps/web uses hand-styled components, not shadcn CLI | CLI is interactive; components added as needed | Haiku S2 scaffold
| 2026-12-09 | Pure rules without fixture coverage are listed as UNIT_ONLY in rules.test.ts and tested with synthetic pages | Fixture-wide firing would be noisy | Haiku S2 rule pack
| 2026-12-09 | 404 vs 410 not a rule | Choosing 410 for removed pages is a policy decision; soft-404 and sitemap-url-not-200 cover the detectable cases | Haiku S2 |
| 2026-12-09 | Page signals persisted as jsonb columns (migration 0007), not new tables | Additive, one row per page, same tenant/RLS as crawl_pages | Haiku S2 |
| 2026-12-09 | Google tokens: one sealed JSON blob per connector, AAD = connector id; refresh token kept when Google omits a new one | Prevents moving a blob between connectors; no plaintext at rest | Sonnet S3 |
| 2026-12-09 | OAuth state is HMAC-signed (key derived from TOKEN_ENC_KEY), 10 min TTL, bound to the session user; callback re-checks writer role | No server-side state table; replay by another user is refused | Sonnet S3 |
| 2026-12-09 | GSC window ends 3 days before today; GA4 ends yesterday; failures/empty = unavailable/refused/failed/no_data observations with null value | Missing data is never 0 | Sonnet S3 |
- Decision 2026-12-09: local demo seed (apps/worker/src/seed.ts) crawls the in-process fixture site with allowLoopbackForTesting; scope is the seed only, never user URLs. Lookups use the dev superuser (FORCE RLS). Web proxies /api/* to the API (same-origin session cookie).
| 2026-12-10 | Five-pillar report = technical health, search visibility, AI visibility, traffic and conversions, work delivered; summary claims must cite metric ids and every number must trace to them or the claim is dropped | The Blueprint text is not in the repo; this follows RUN.md S6 (every claim links to its metric) | Haiku |
| 2026-12-10 | Report pillars corrected to plan §2G: Win search, Map prompts, Answer clearly, Prove expertise, Earn mentions; Work delivered is a separate section (report-v3). Mapping: win search = clicks/impressions/top-10/indexability/sessions/leads/revenue; map prompts = prompts tracked, question-style GSC queries, answers collected; answer clearly = pages without main text/summary/question headings/valid schema, readiness checks failing; prove expertise = author, organisation markup, confirmed brand facts; earn mentions = mention rate, citation rate, AI sessions/leads/revenue | The Blueprint docx has no pillar text (§2G is in the Build Plan v2 doc, not in the repo); names are the owner's, metric mapping is mine from stored data | Haiku |
| 2026-12-10 | Keyword-stuffing rule compares a page's top-word share with its on-site template peers (>=4 pages, share >=6% and >=2.5x median), not with SERP peers | Only SERP titles/URLs are stored, not peer bodies, so SERP-body comparison is impossible; no density target is shown | Haiku |
| 2026-12-10 | Prod caps (no earlier figure existed): postgres 1 CPU/1 GB, redis 0.25/256 MB, api 0.75/512 MB, web 0.75/512 MB, worker 1.5/1.5 GB (Chromium) + pids 512; web/api only on 127.0.0.1:3040/3041 | Conservative on a shared VPS; total at most 4.25 CPU / 3.8 GB |
| 2026-12-10 | Worker image on Debian slim (not Alpine); nginx file is installed as HTTP-only bootstrap until the certificate exists, XFF is set to $remote_addr | Chromium needs glibc; certbot needs port 80 first; client XFF must not be trusted |
| 2026-12-10 | Owner override: deploy to the production VPS now despite the load NO-GO in docs/vps-audit-2026-12-b.md; light mode; deploy over SSH from the owner's PC instead of deploy.yml for this one run; domain is ddotsseo.com (apex canonical + www) | Explicit owner instruction 2026-12-10 | Sonnet |
| 2026-12-10 | Light-mode caps (supersede the earlier prod caps): api/web/worker 0.5 CPU/512 MB each (worker pids 512), postgres 0.5/768 MB (shared_buffers 128MB, max_connections 40), redis 0.25/128 MB (maxmemory 96mb); worker CRAWL_CONCURRENCY=1, CRAWL_JOBS_CONCURRENCY=1, COLLECT_JOBS_CONCURRENCY=1, CRAWL_MAX_PAGES=200 (also in server .env for the API cap); json-file logs 10m x3; DDSEO_SCHEDULERS=off (implemented in apps/api/src/main.ts, gates reminders, retention sweep and stale-run sweep; default on in code, off in server .env) | Shared VPS load was above its limit; rank/AI jobs are user-triggered, no other schedulers exist | Sonnet |
| 2026-12-10 | Server ADMIN_EMAILS = the only admin address the repo already uses (local .env demo address); no real owner email is written to any committed file | Owner rule: do not invent an email | Sonnet |
| 2026-12-10 | Removed the confirm_audit_go (Phase 0 audit GO) gate from deploy.yml: deploys are now automatic on push to main after CI passes (workflow_run) plus manual workflow_dispatch; dedicated ddseo-deploy SSH user with forced command; automatic rollback to the previous tag | Owner override 2026-12-10 (deploy channel via GitHub Actions only) | Sonnet |
| Admin panel (plan §2U): cross-tenant views use two trigger-maintained directory tables (admin_org_index, admin_member_index: name/role only) plus per-workspace withTenant reads; no BYPASSRLS role and no policy changes, so tenant RLS is untouched. Admin writes touch only global tables (admins, admin_audit_log append-only, admin_settings, workspace_overrides) | Satisfies "never weaken tenant RLS"; a separate DB role cannot be created from migrations | Sonnet |
| Admin access = admins table by current email (ADMIN_EMAILS only while the table is empty), 2FA required unless ADMIN_REQUIRE_2FA=0 (local/test only), 600 reads and 120 writes per minute per admin, every mutation audited with before/after/IP | Plan §2U + ADDENDUM | Sonnet |
| Provider kill switch and monthly USD cap are enforced in reserveBudget (db package) for DataForSEO, and in the mail sender for Resend; other providers show status and spend only until they have a paid call path | One enforcement point for all paid calls | Sonnet |
| Workspace suspend = workspace_overrides.suspended (read-only, works without a licence); limit overrides merge over licence limits | Admin controls | Sonnet |
| Containers/deploy/backup/restore-drill facts come from host scripts (infra/scripts/record-status.sh) into admin_settings.system_snapshot, because the API container has no docker socket | Safe on the shared VPS | Sonnet |
