# DDSEO autonomous runbook (Claude Code follows this; owner only types "continue")
Each session: read CLAUDE.md, docs/PROGRESS.md, then this file. Take the first unchecked task, build, test, commit, tick it in PROGRESS.md, repeat.
[S] = Sonnet task; everything else Haiku. Full spec per sprint: Build Plan v2 (https://claude.ai/artifact/KPtiNHcnfKzFLxR1vhaYpJ).
Model rule: never stop to switch models. For an [S] task, delegate it to the `ddseo-sonnet` subagent (.claude/agents/ddseo-sonnet.md, model: sonnet) and continue with the next task when it returns.
Permission denial: never retry or route around it. Log it in BLOCKERS.md, print one line "BLOCKED: <command> — owner approval needed", then continue with the next task that does not depend on it.

## Fine-tune rules (plan §2F–§2N, 2026-12-09)
- AI writes words, never numbers: every figure from a provider/connected source with its info class; AI text = `generated`.
- Every automated site change needs human approval: no unattended publishing, no auto-accepted links.
- Each rule carries default severity critical/high/medium; priorityScore = severity × pages × traffic.
- No rich-result promises (FAQ/HowTo), no llms.txt visibility claims, no composite scores.
- Order: build S2→S6 (paid beta) first; S7–S9 after the S6 gate.

## Owner one-time steps (outside automation)
- Git + GitHub repo: auto mode refuses creating a repo and the first push. Owner switches to normal permission mode once (Shift+Tab) and approves Claude Code's prompt; afterwards back to auto mode.

## NOW — local live (owner request 2026-12-09, do before anything else)
- One command `pnpm local` (root script → scripts/local.mjs, Windows-safe, no bash): (1) if no `.env`, copy `.env.example` and fill local values (random BETTER_AUTH_SECRET, TOKEN_ENC_KEY 32-byte hex, API port 3001, WEB_URL http://localhost:3000, API_URL http://localhost:3001; Google/Resend/R2/PSI left empty = features show "not connected"); (2) `docker compose -p ddseo-dev -f infra/compose/<dev file> up -d` for Postgres 5440 + Redis 6390, wait until healthy; (3) run roles SQL + `pnpm db:migrate`; (4) seed script (idempotent): demo org "DDSEO Demo", owner user demo@ddseo.local / Demo12345!, one project on the local fixture site, one completed crawl with findings, actions and AI-readiness evidence, all rows is_demo=true; (5) start api (watch), worker, web (`next dev -p 3000`) together via turbo `dev` tasks with prefixed logs.
- Add `dev` scripts to apps/api and apps/worker (tsx watch). Sample-data badge must show on demo rows. Missing provider keys must never crash startup.
- Verify yourself: /api/health 200; sign-in with demo user returns session cookie; GET projects/findings returns seeded data; web pages /en and /ar return 200 (curl). Then print exactly: "LOCAL READY: http://localhost:3000 — demo@ddseo.local / Demo12345!". README: 5-line "Run locally" section. Commit + push.

## NOW-2 — usable local app (owner request 2026-12-09; do next, before S3 checklist)
Owner saw only "Choose a project to see its overview." Make the local app a usable product with the seeded demo data:
- Auth gate: signed-out → /[locale]/sign-in; after sign-in → Overview of the first project; selected project kept in a cookie.
- App shell: left sidebar (Overview; the 10 modules from plan §2A; Actions; Reports; Settings), top bar with project switcher, EN/AR toggle (RTL mirrors), user menu with sign-out. Modules not built yet show a short description + "Arrives in sprint Sx" — never a blank page.
- Overview: project header (domain, last crawl time, status), findings by severity (critical/high/medium counts), top 10 actions by priority, AI-readiness checks pass/fail list, foundations-first blockers, "Run crawl" button (enqueues; status updates via polling). No composite score.
- Site Health (Technical Audit): findings table with severity/rule/template filters, search, pagination; row → finding detail with evidence.
- Actions: list with status change, assign to me, request verification. Projects: list + create form (domain, market, language).
- Settings → Connections: Google, Bing, GA4, PageSpeed, Resend, R2 each "Not connected" + what is needed.
- Design: clean SaaS look, Tailwind, Inter + IBM Plex Sans Arabic, light theme, severity chips, empty states that say the next step.
- Verify: Playwright headless smoke test — sign in → Overview shows seeded counts → Site Health shows rows → finding detail → /ar is RTL; save screenshots to docs/private/screens/. Then print "LOCAL READY v2: http://localhost:3000 — demo@ddseo.local / Demo12345!". Commit + push.

## NOW-3 — polish from owner's screenshot (2026-12-09; do next)
- AI readiness list: human labels + one-line meaning instead of rule ids (e.g. "AI bots can read the page"); add per-bot rows (GPTBot, ClaudeBot, PerplexityBot, Google-Extended, CCBot, meta-externalagent, meta-externalfetcher: allowed/blocked/unknown); a check with no applicable pages shows "Not applicable", not "Pass".
- Top actions: show severity chip + pages affected instead of the raw priority number (all show 60 without traffic data).
- Top bar: EN/AR toggle and user menu (email, sign-out) must be visible top-right; layout uses full width (sidebar + fluid content, max ~1280px, left-aligned with the sidebar), not a narrow centered column.
- Run crawl on the seeded loopback project: disable the button with "Sample project — create your own project to crawl a real site"; real projects crawl normally.
- Re-run the Playwright smoke test, update screenshots, commit + push, print "LOCAL READY v3".

## S0 Readiness
- Repo exists (owner created https://github.com/ddotsmedia/ddseo, 2026-12-09). If no .git: `git init -b main`, `git remote add origin https://github.com/ddotsmedia/ddseo.git`, commit all, `git push -u origin main`. If push is denied, log BLOCKED once and continue building. Secrets VPS_HOST/VPS_USER/VPS_SSH_KEY via `gh secret set` if available (else BLOCKERS.md).
- Fill docs/benchmarks/*.csv: 300 keywords (150 AR/150 EN, UAE), 60 prompts, 30 UAE/GCC domains. Mark status "draft — owner review".

## S1 Foundations (done 2026-11-27; tick when CI green on GitHub)
- CI green on GitHub (fix only what CI reports).

## S2 Thin slice
- [S] apps/api: NestJS + Better Auth (email/password, TOTP 2FA, organisations), tenant guard → withTenant; GET /api/health; isolation tests per endpoint.
- API: projects, crawl runs (enqueue), findings, actions (create/assign/request verification), validations.
- apps/web: Next.js App Router, next-intl en/ar RTL, shadcn; screens: sign-in, Overview (stub), Site Health, Finding detail with evidence, Actions. "Sample data" badge when is_demo.
- Report snapshot v0: freeze observation/finding ids → HTML.
- AI Readiness Audit HTTP checks (pass/fail + evidence, no composite score): robots.txt access for GPTBot, ClaudeBot, PerplexityBot, Google-Extended, CCBot; meta robots/X-Robots per AI bot; structured data present+valid; main text present in raw HTML; llms.txt present/absent (no ranking claim). Fixtures + tests.
- Schema completeness by page template (Organization, LocalBusiness, Product/Offer, AggregateRating, FAQPage, Article): present + valid; machine readability only, no rich-result promise.
- More crawl rules (fixtures + tests each): https-mixed-content, http-not-redirected-to-https, click-depth>3, orphan-in-sitemap, near-duplicate (simhash), meta-description missing/duplicate, image-alt-missing.
- E-E-A-T presence rules: author byline/page, Person/Organization schema, about/contact/privacy pages (presence only, no score).
- Info checks: RSS feed presence/validity; AMP↔canonical pairing.
- UI naming: GEO = Generative Engine Optimisation (tooltip); location SEO = Local SEO module.
- R2 StorageProvider (+ filesystem driver for dev); store page HTML evidence with sha256 + expiry.
- Dockerfiles api/web; add to prod compose on audited ports; e2e: crawl → finding → action → verified → report.
- Indexability pack: X-Robots-Tag, robots.txt fetch 4xx/5xx, sitemap URLs blocked by robots, canonical conflicts (target non-200/noindex/redirect; multiple canonicals), sitemap hygiene (non-200/noindex/non-canonical), soft 404, 404 vs 410, redirect loops, internal links to redirects, 302/307 alive ≥3 crawls.
- URL hygiene pack: trailing slash, www/non-www, http/https, letter-case duplicates; parameter classification (session, sort, filter, print, search, tag, archive) + index advice; faceted navigation.
- hreflang pack: return links, valid codes, x-default, self-reference, targets canonical + 200; high severity on en/ar sites.
- Page weight pack: HTML size, DOM node count, broken external links (HEAD, rate-limited), BreadcrumbList, image sitemap. Info: security headers, SSL expiry.
- Extractability: question headings, answer within ~60 words of heading, summary block, comparison tables as HTML not images, visible date = dateModified, About page states what/who/where/contact.
- Product schema completeness: offers (price, currency, availability), aggregateRating, brand, GTIN/SKU. Add meta-externalagent + meta-externalfetcher to AI-crawler access.
- Foundations-first engine rule: hold AI-visibility actions on pages with blocking indexability findings and name the blocker. Flag outdated FAQ/HowTo rich-result advice.

## S3 Connected data + first deploy
- [S] Google OAuth (webmasters.readonly, analytics.readonly), encrypted tokens, revoke; GSC + GA4 collectors as `connected` observations (no_data ≠ 0).
- Unified Analytics data: GA4 sessions by channel incl. explicit AI-referral rule (chatgpt.com, perplexity.ai, gemini.google.com, copilot.microsoft.com, claude.ai — rule text stored + shown), key events = leads, ecommerce = revenue; connected class only, gaps not zeros.
- SXO Intelligence: PSI + CrUX Core Web Vitals (field vs lab labelled) joined with GA4 engagement/conversion per landing page.
- SXO conversion-readiness checks on commercial-intent landing pages: visible CTA, pricing/contact route, form presence, mobile tap targets.
- GSC URL Inspection for priority pages (quota-aware queue): index status + Google reason.
- Overview dashboard; report templates HTML/PDF → R2; email via Resend.
- [S] Run docs/vps-audit-spec.md (read-only) → docs/vps-audit-YYYY-MM.md with GO/NO-GO and chosen ports.
- [S] First deploy: only if audit = GO → `gh workflow run deploy -f confirm_audit_go=GO`; nginx file + certbot via deploy job; verify site visually and 5 reference sites.
- Nightly pg_dump → R2 (14 daily + 8 weekly) + one restore drill logged.
- Setup checklist: GSC, Bing, GA4 connected; sitemap submitted; robots.txt; SEO plugin detected (generator meta); manual actions + security issues owner-confirmed with date (not in GSC API); reminder on sitewide traffic drop.
- Bing Webmaster connector + IndexNow ping after a verified fix. AI conversions per AI source (GA4 key events). PSI diagnostics labelled 'speed' + TTFB.

## S4 Keywords and rankings
- DataForSEO SerpProvider + Labs (standard queue), keyword sets, rank tracking with SERP evidence.
- AEO Intelligence: question research (Labs questions + PAA from stored SERPs), answer visibility per question cohort (PAA, featured snippet, AI Overview presence) with numerator/denominator.
- AEO zero-click exposure: GSC queries with high impressions + low CTR where SERP shows AI Overview/featured snippet.
- Keyword mapping (keyword → target URL) + cannibalisation flag (2+ own URLs with impressions for one query, GSC query×page).
- Topic clusters by SERP overlap (shared top-10 URLs; deterministic).
- Search trends (DataForSEO Google Trends/Trends API) as `estimated`.
- Content decay: pages with GSC clicks below own 3/6-month baseline → refresh action.
- Paid vs organic overlap from ads already in stored SERPs (no extra provider cost).
- Platform registry: packages/shared/src/platforms.ts — versioned host list tagged by type (docs, dev_community, publishing, reviews_launch, documents, site_builder, ugc), incl. subdomain hosts (*.github.io, *.netlify.app, *.vercel.app, *.gitbook.io, *.hashnode.dev, telegra.ph, notion.site).
- Third-party share of SERP: per keyword set, top-10 share for owned / competitor / third-party platform (by registry type).
- Competitor Intelligence v1: SERP overlap + share of ranking keywords vs competitors (same market/date).
- Budgets: reservation FOR UPDATE, ledger, cost preview, 50-parallel race test.
- BOFU page gaps incl. '[competitor] alternatives' and 'X vs Y' queries with no matching page.
- Refresh queue: triggered by decay, rank loss or outdated facts; optional per-page interval; refresh counts only with a content diff.
- AI actions (Haiku, words only): long-tail ideas grouped from DataForSEO data; SERP angle analysis from stored top 10 (all cover / none cover / 5 angles).

## S5 AI visibility pilot
- [S] Versioned cohorts, aliases (AR/EN/translit), LLM Scraper (interface) + LLM Responses (model_api), extraction + user corrections, 4 metrics with coverage; 200-answer adjudicated set.
- GEO Intelligence: competitor recommendations (which brands AI answers recommend per prompt) + AI share of voice vs competitors, per surface, never merging interface and model_api.
- GEO brand accuracy (AIO): brand_facts table (services, prices, locations, hours, contact) per project; compare AI answers → flag wrong/outdated claims with answer text; extraction = generated, analyst confirms.
- GEO 'best X for Y' prompt templates per market (AR/EN).
- Cited-passage finder: map AI citations to the exact section of the customer page.
- Google AI Mode tracking (DataForSEO AI Mode SERP API): answer + cited sources per keyword, separate series from AI Overviews.
- Entity recognition: Knowledge Graph Search API + Wikidata presence; sameAs consistency check.
- AI citation source map: cited domains grouped by registry type + market.
- AI brand perception, citation gap audit, prompt research (AI keyword volume + GSC conversational queries), buyer-journey coverage matrix.
- Brand fact publisher: fact sheet → Organization/LocalBusiness JSON-LD + sameAs, optional llms.txt draft, Wikidata checklist (never edit Wikidata/Reddit). Entity annotation (Wikidata/KG ids as about/mentions).
- Copilot and Meta AI surfaces only if a provider supports them; otherwise log in BLOCKERS.

## S6 Paid beta
- Unified Analytics dashboard (search, AI traffic, leads, revenue).
- Unified Analytics journey view: found (AEO) → cited (GEO) → visited → chosen; per-stage metric + source, no combined score.
- Microsoft Clarity connector (customer token): daily snapshot job (limit 10 req/project/day, last 1-3 days) → SXO behaviour metrics.
- KPI targets per goal with progress; action outcome view (connected leads/revenue in observation window vs baseline, labelled 'association, not proven cause').
- Own launch assets (genuine only): Product Hunt, G2/Capterra/Trustpilot profiles, GitHub org docs, Show HN/Indie Hackers posts, Dev.to/Hashnode cross-posts with canonical to ddotsseo.com — log as owner tasks in BLOCKERS.md (needs owner accounts).
- Public site (13 pages + one page per module, en/ar), free 50-page audit, methodology page.
- All 8 acceptance suites in tests/acceptance green.
- Dashboard adds: AI conversions, rolling 28-day mention/citation view, foundations-first roadmap, technical checklist (critical/high/medium, exportable), five-pillar client report, monthly summary (Haiku; every claim links to its metric).
- Free AI visibility check (5 prompts × 2 surfaces) + public tool comparison page.
- Public signup: email + verified email (Resend), Cloudflare Turnstile on signup, one licence per email and company domain; Google sign-in when OAuth keys exist.
- Launch = free licence keys, no payments (owner 2026-12-09). Owner admin generates keys (format DDSEO-XXXX-XXXX-XXXX, stored hashed, single-use, optional email/domain binding, batch create + CSV export). Signup requires a valid key; redeeming gives Growth features for 90 days from redemption.
- Licence limits per month (cost guard): 3 projects, 2,000 crawled pages, 300 tracked keywords, 50 AI prompts, provider spend cap AED 60/month via budget ledger; banner with days left; emails at redemption, day 75, day 88, expiry.
- Expiry: workspace read-only (data kept 30 days, then deleted with notice), "Request renewal" button notifies owner; owner can extend/revoke/suspend from admin.
- Stripe Checkout/Portal (AED 199/599/1,499) = deferred to P2 after launch; keep plan/limits model so billing plugs in later.
- Free forever (lead gen, no login): 50-page audit + free AI visibility check, rate-limited per IP/domain, result page with "Request a free licence key" (form → owner admin queue).
- Legal + trust pages: Terms, Privacy (UAE PDPL), Refund, Data retention, Methodology; company = Ddotsmedia Technologies LLC; cookie notice only if analytics cookies used.
- Admin: owner-only page with licence keys (create/revoke/extend), signups, active licences, provider spend per workspace, suspend.

## S7 Backlinks + content (Haiku)
- SEO Intelligence backlinks: DataForSEO Backlinks — new/lost, referring domains, overlap, link gaps (Competitor Intelligence).
- Link source classification: referring domains tagged by registry type + rel (nofollow/ugc/sponsored); profile links not counted as editorial.
- Off-site presence check: brand profiles on platforms the market's AI answers/SERPs actually cite (observed evidence only).
- Risk flag (info only): visibility dependent on manufactured third-party pages; link Google site reputation abuse policy.
- NEVER build: auto-publishing to third-party platforms, review generation, link schemes.
- Unlinked brand mentions + sentiment (DataForSEO Content Analysis API).
- Backlinks anchor-text distribution + link relevance.
- Log file analysis: upload access logs → Googlebot (reverse-DNS verified) + AI-crawler hits per URL/day; drop IPs after verification.
- Intrusive interstitial check (renderer, mobile).
- Google Merchant API (customer OAuth): feed disapprovals/issues.
- Reputation view (ORM): reviews + mention sentiment + AI brand-accuracy flags; alert when negatives rise vs own baseline.
- Ecommerce checks: Product schema with price/availability, duplicate variant URLs, thin collection pages.
- Content Intelligence: inventory, topic coverage vs SERP, freshness, internal links, briefs (AI drafts = generated class, linked evidence).
- AI Readiness render checks + accessibility checks on rendered pages (renderer profile, only if VPS audit allows).
- Rendering pack (renderer): raw vs rendered diff (content, links, canonical, robots), JS-only links, infinite scroll without paginated URLs, mobile/desktop parity. Crawl budget from logs for >10k-URL sites.
- Backlink gap (DataForSEO domain intersection); brand profile consistency across sameAs profiles; YouTube presence; original-value inventory; cluster link gaps; BOFU gaps report.
- Internal link queue (suggest only); AI actions: content brief v2, competitor coverage matrix (≤3 pages), title/meta options (5, length-checked), content upgrade; drafts pushed to CMS as draft only (WordPress REST).
- CTA-intent match per landing page; AI product card check (ecommerce, if provider returns cards).
- (plan §2Q) Over-optimisation rules: keyword stuffing (target term share far above the page's SERP peers, info + medium), thin indexable pages (low main-text words vs template peers), boilerplate-heavy pages; no keyword-density targets shown.
- (plan §2Q) Agent readiness checks (info): key actions (contact, pricing, booking, product) reachable without JS; forms have labels; machine-readable price/stock; public product feed detected. No "AI agent score".
- (plan §2Q) Overview "3 questions" strip: Are we cited by AI? (GEO citation rate) · Does content match intent? (intent/CTA match + BOFU gaps) · What proof do we show? (original-value inventory: data, examples, case studies, authors) — each links to its evidence, no combined score.
- (plan §2Q) Public site explainer page "Old SEO vs new SEO" (en/ar): retrieval → citation → trust → conversion, mapped to DDSEO modules.

## S8 Change delivery
- [S] Change scheduler: schedule/pause/rollback; channels WordPress plugin, Cloudflare Worker, API; approval queue for every change; re-crawl verification. Deploys brand facts, template schema rules, internal links, title/meta.
- [S] Page-group split tests + AEO/GEO experiments: test/control by template, GSC forecast, confidence range, evidence not proof.

## S9 Local SEO (weeks 17–19)
- [S] Google Business Profile API (customer OAuth; needs Google access approval — log in BLOCKERS if pending).
- Reviews & ratings: DataForSEO Reviews APIs (Google, Trustpilot) + GBP — count, rating, trend.
- Local ranking grids via DataForSEO Maps (grid points with coordinates, reproducible); reviews, categories, listing consistency monitoring.

## Backlog after first deploy (owner ideas, plan §2R)
- Observed time-to-impact per action type: days from "fix verified" to first observed change in the linked metric (rank, AI citation, snippet, clicks), shown per project and as a median across projects of the same market. Labelled observed, never a promise; no fixed "1–3 months" claims anywhere in UI or marketing.

## Admin panel (owner request 2026-12-10, plan §2U) — build BEFORE Post-launch P1
- ADDENDUM (owner, 2026-12-10): admin list moves from ADMIN_EMAILS to a DB table (migration, additive) managed in /admin → "Admins": add/remove admin by email, cannot remove the last admin, every change audit-logged; the AdminGuard checks the table at runtime by the account's current email. ADMIN_EMAILS stays only as bootstrap fallback (used when the table is empty). After deploy: add the owner's real admin email (admin@ddotsseo.com — owner-confirmed in chat 2026-12-10; the account must be created/signed up on production, set an initial password out-of-band and report it once) via the Admins page/API on the server DB, and KEEP demo@ddseo.local as admin until the owner confirms sign-in with the new address; then report so the owner can remove it.
Security: /admin only for ADMIN_EMAILS with 2FA enforced; separate admin API module using a dedicated admin DB role (never weaken tenant RLS for normal routes); every admin action written to admin_audit_log (who, what, target, before/after, IP); rate-limited; no customer secrets shown (tokens masked).
- Dashboard: KPI cards (signups today/7d/30d, active licences, expiring in 14 days, licence requests pending, active workspaces, crawls today, pages crawled, rank/AI checks, provider spend today/month vs budget, error rate); charts: signups and redemptions per day, crawls per day, provider spend per day by provider; tables: latest signups, failed jobs, top workspaces by spend.
- Users: search/filter, detail (orgs, roles, last sign-in, 2FA on/off), disable/enable, force password reset, resend verification, revoke sessions.
- Workspaces (orgs): list with plan/licence, usage vs limits, projects count, spend; detail page; suspend/unsuspend; extend licence; adjust limits per workspace; read-only "view as" (logged, banner, no writes).
- Licences: batches, create/revoke/extend/suspend, bind to email/domain, CSV export, redemption history.
- Licence requests: queue from the public form (company, email, site, note), approve → auto-create key + email it, reject with reason.
- Projects: all projects with domain, last crawl, status, failures; re-run crawl; archive.
- Jobs & queues: BullMQ queue sizes, active/failed/delayed per queue, retry/remove failed job, pause/resume a queue, stuck-crawl list.
- Providers: status per provider (configured / not configured / last error), spend per provider, monthly caps editable, kill switch per provider.
- System health: ddseo containers CPU/RAM (docker stats for ddseo-* only), DB size, Redis memory, disk free, current RELEASE sha, last deploy result, backup last run + restore drill result.
- Emails: outgoing email log (to, template, status), template preview, test send.
- Feature flags & settings: toggles (schedulers, free tools, sign-up open/closed, WhatsApp alerts, maintenance banner), announcement banner text (en/ar).
- Audit log viewer with filters and CSV export.
- UI: same design system, sidebar section "Admin", en/ar, responsive tables with search, sort, pagination; empty states.
- Tests: admin-only access (403 for non-admin, 2FA required), audit row for each mutating action, no tenant data via normal routes; Playwright smoke for dashboard, users, licences, requests, queues.

## Clean URLs (owner request 2026-12-10) — do NEXT, before the theme stage
- https://ddotsseo.com/ serves the public home directly (200, no redirect). English has NO locale prefix (next-intl localePrefix "as-needed", default en); Arabic stays under /ar/ (https://ddotsseo.com/ar).
- Public pages at clean paths: /methodology, /compare, /free-audit, /free-ai-check, /request-licence, /old-vs-new-seo …; /welcome → 301 to /.
- App moves under /dashboard (Overview) with module pages at /dashboard/<module>, so the root stays public; signed-in users on / see the home with a "Go to dashboard" button.
- 301 redirects: every old /en/... URL → its unprefixed path; /en → /. Update sitemap.xml, canonical and hreflang (en = unprefixed, ar = /ar), internal links, emails, smoke tests, TESTING.md.
- admin.ddotsseo.com unchanged (root → admin dashboard).

## UI theme rollout (owner request 2026-12-10, plan §2W) — do FIRST within Post-launch P1
- Apply docs/DESIGN.md to every page: Tailwind theme tokens (colors, fonts, radius) in one place; public pages, app shell (navy sidebar, top bar), Overview, Site Health, Actions, Keywords, GEO, Reports, Settings, Admin; English + Arabic (RTL); match the three mockups in the design canvas. Re-run Playwright smoke + screenshots; contrast check AA.
- (owner screenshot 2026-12-10) Navigation cleanup with the theme: sidebar groups — Overview · Modules (the 10, each module page holds its sub-pages as tabs, e.g. Content → Intelligence/Refresh/Drafts, Technical → Rendering/Bot logs/Changes) · Work (Actions, Goals & outcomes, Roadmap & checklist, Experiments, Reports) · Settings; remove duplicates (Local SEO twice, Content vs Content intelligence); "Admin" link only for admins; top bar always shows project switcher, EN/AR, account menu. Empty state when no projects: "Create your first project" button → getting-started wizard, never a bare "Choose a project".

## Easy mode (owner request 2026-12-10, plan §2X) — with the theme rollout, first in P1
- One-box start: on the empty Overview a single field "Enter your website" → creates the project (market/language auto-detected from the site, editable later) and starts the first crawl in one click.
- Plain-language findings: every finding shows "What's wrong", "Why it matters", "How to fix" (step list + copy-ready code/snippet where possible, WordPress/Shopify tips), and "Mark as fixed → re-check this page" (single-page re-crawl).
- Simple / Expert toggle: Simple hides raw rule ids, metrics jargon and secondary tabs; default Simple for new users.
- "Do this next" card on Overview: the 3 most valuable actions with estimated effort (5 min / 30 min / developer).
- Progress tracker: % of critical/high issues fixed since first crawl, with a small trend line.
- Command palette (Ctrl/Cmd+K): jump to any page, project or finding; global search.
- Help everywhere: ⓘ tooltips on every metric (one sentence), short guided tour on first sign-in (skippable), link to /guide section.
- Weekly email "Your SEO this week" in plain language (top 3 wins, top 3 to-dos).
- One-click shareable report link and "Download fix list" (PDF/CSV) for developers.
- Every page: loading skeletons, clear empty states with a button, toast confirmations, no dead clicks (Playwright test clicks every nav link and button and fails on no navigation/no response).

## UX rework from competitor study (owner request 2026-12-11, plan §3A) — run right after the current Easy mode stage, before §2Y
Benchmarks: Semrush free account (no card, 1 project, small daily limits, project dashboard with "Set up" per tool), Ahrefs Free (free for verified sites), Peec AI (2–3 onboarding questions, AI-suggested topics/prompts, Overview/Prompts/Sources/Models nav, public read-only dashboard link), Otterly (paste prompts → pick engines → done).
1. No licence wall: sign-up auto-creates a workspace on a FREE tier (1 project, 100-page audit/month, 10 keyword lookups/day, 10 AI prompts weekly, cost-capped). Licence key = upgrade to Growth for 90 days, entered from Settings → Plan or an "Upgrade" banner — never a blocking screen. Existing no-org accounts get a free workspace automatically. Optional "Verify your site" (GSC connect or DNS TXT/meta tag) unlocks a larger free crawl.
2. 3-question onboarding (one screen each, progress dots, back/skip): (1) your website → auto-detect brand name, country, language; (2) confirm 3 competitors suggested from SERP overlap; (3) pick topics → AI-suggested prompts and keywords (editable). Then start the first crawl + AI check and land on Overview with results filling in live.
3. Project dashboard = tool cards (Site audit, Rank tracking, AI visibility, Backlinks, Local) each showing its headline number or a single "Set up" button; "Limits" button shows remaining usage.
4. GEO module simple nav: Overview · Prompts · Sources · Models · Competitors.
5. Public read-only share link for any project dashboard (toggle on/off, expiring).
6. Layout polish: centred single-column for forms/onboarding (no empty half-screen), page titles with one-line explanation, consistent primary button position, breadcrumbs, empty states with an illustration-free icon + one action.
7. Onboarding checklist widget (5 steps, dismissible) + "What's next" hints on each module's first visit.
Tests: Playwright journeys — new user sign-up → onboarding → first crawl visible in < 3 clicks; free-tier limits; licence upgrade from Settings; share link read-only. Deploy via Actions as usual.

## Easy public site + easy admin (owner request 2026-12-10, plan §2Y) — with Easy mode, first in P1
Public site:
- Hero "instant check": one field "Enter your website" → within ~30 s shows 5 plain-language results (indexable?, AI crawlers allowed?, title/meta ok?, mobile speed band, schema found?) + "Get the full report free" (licence request prefilled). Rate-limited, no sign-up.
- Plain words everywhere: short sentences, no jargon on first view; "What is SEO / AEO / GEO?" 3-card explainer with one example each.
- Sticky bottom bar on mobile: "Free check" + WhatsApp chat button; prominent العربية toggle; remembers language.
- 60-second product tour: click-through screenshots of the demo workspace (no video needed).
- Licence request in 2 steps (email + website, then optional company/phone), instant confirmation screen + email, status page "Your request is pending/approved".
- Clear pricing/licence card: what you get free for 90 days, limits in plain numbers.
Admin panel:
- "Today" home: a to-do inbox (pending licence requests, failed jobs, expiring licences, new sign-ups) with one-click Approve / Retry / Extend / Email, and undo for 10 s.
- Global search (Ctrl/Cmd+K) across users, workspaces, projects, licences, requests; quick-action buttons in results.
- Bulk actions with checkboxes (approve requests, extend licences, resend emails); saved filters.
- Notification bell + optional email/WhatsApp to the owner for new licence requests and failures.
- Simple charts with one-sentence captions ("12 sign-ups this week, up from 7"); hover tooltips on every metric.
- User/workspace detail as one page with tabs (Overview, Licence, Projects, Activity, Emails) and a "Send email" button using templates.
- Mobile-friendly admin (cards on phone, tables on desktop); confirm dialogs only for destructive actions, with plain explanation.
- Help: ⓘ on every admin setting, a short admin guide page.

## Post-launch P1 (owner request 2026-12-10, plan §2S) — build locally, deploy with light-mode process
- Public site accuracy: module cards show "Live" for built modules (SXO, Local SEO, Content, Competitor were built in S7/S9); "Needs connection" where a key is missing; never "Coming soon" for built features.
- Getting-started wizard after licence redemption: 1) add site 2) first crawl 3) connect Google (optional) 4) add 10 keywords 5) add 5 AI prompts 6) invite a teammate — progress bar, skippable, resumes.
- In-app guide /guide (en/ar): one page per module — what it shows, how to read it, what to do next; "?" help link on every page header to its guide section.
- Public read-only demo workspace (sample data, badge, no sign-up) linked from the home page.
- Team: invite by email with roles (owner/admin/analyst/viewer), pending invites list, remove member.
- Agency: multiple client workspaces under one licence holder, workspace switcher, white-label PDF report (agency logo/name/colours), client read-only share link (expiring).
- Alerts: weekly email digest (wins, drops, new critical findings, AI mention change) + instant alerts for new critical findings and big rank/AI drops; per-user settings.
- Optional WhatsApp alerts via WhatsApp Cloud API (owner provides keys later; fixtures until then).
- (owner idea 2026-12-10, competitor landing page) Free AI check result: one card per assistant — ChatGPT, Gemini, Claude, Perplexity, Google AI Overviews (Grok only if a provider supports it) — each showing the REAL result of the tested prompts: "Recommends you", "Mentions you", "Not mentioned", or "Not tested"; never a pre-filled "doesn't recommend you" before testing. Names as text, no third-party logos.
- Personalised audit links: /free-ai-check?site=example.com pre-fills the site and shows "Free AI visibility check for example.com"; admin can generate these links for outreach (UTM tagged, rate-limited).
- Trust ticks under the CTA: "Free · no card", "About a minute", "Results show their evidence".
- GEO surfaces: add Claude to prompt tracking where the provider supports it (DataForSEO LLM responses); Grok when available.
- (owner idea 2026-12-10, "Find / Write / Fix / Prove") Workflow view in Easy mode: a 4-step home — Find (questions, topic map, rival pages, page-2 keywords, priority list) → Write (briefs, answer/comparison/use-case pages, refresh, voice check) → Fix (titles, links, schema, speed, merges, orphans) → Prove (ranks, AI answers, sources cited, leads, experiment log + verdict). Each step links to the existing pages; no new data.
- Page-2 finder: keywords ranking 11–20 (GSC + rank tracker) with the ranking URL and the gap to page 1 → "quick wins" list.
- Merge planner: cannibalising or thin pages on one topic → suggested keeper page, merge outline and 301 map (approval queue; DDSEO never redirects by itself).
- Brand voice check: owner sets voice rules + example text per workspace; AI drafts and title options are checked against it (flags only, no auto-rewrite).

## Complete SEO / AEO / GEO suite (owner request 2026-12-10, plan §2Z) — after §2Y; DataForSEO on fixtures until DFS keys exist, then verify live
Keywords (SEO):
- Keyword explorer: seed keyword or URL → ideas, related, questions; columns volume, difficulty, intent, CPC, trend, SERP features; filters (volume, KD, intent, words, include/exclude), AR/EN + transliteration, market selector (AE, SA, QA, KW, OM, BH, EG, US, UK); save to lists; export CSV.
- Domain overview for any domain: ranked keywords, top pages, estimated traffic (labelled estimate), competitors.
- Keyword gap: you vs up to 4 competitors — missing, weak, strong, shared; one click → add to list or brief.
- Rank tracker: lists with tags, desktop + mobile, country/city (local), daily or weekly schedule (budgeted, scheduler respects light mode), position history chart, position distribution (1–3, 4–10, 11–20, 21–100), share of voice vs competitors, SERP feature ownership, ranking URL changes alerts.
- Keyword clustering by SERP overlap → topic map; keyword → page mapping; cannibalisation; content brief from a keyword or cluster.
AEO:
- Question explorer (PAA, Labs questions, Search Console questions) grouped by topic; PAA tree; featured snippet opportunities (you rank 2–10 and a snippet exists); AI Overview presence + your citation per keyword; answer-ready checklist per target page.
GEO:
- Prompt tracker: prompt lists per topic/market (AR/EN), surfaces ChatGPT, Gemini, Perplexity, Google AI Overviews, AI Mode (Copilot/Meta when a provider supports them), daily/weekly runs; brand mention rate, citation rate, position in answer, sentiment, competitor share of voice, cited URLs and domains; answer history diff; prompt suggestions from keywords and questions.
- AI citation opportunities: domains AI cites for your topics where you are absent → outreach list.
Shared:
- One "Search visibility" dashboard: Google rankings + AI Overviews + AI answers side by side per topic, no combined score; alerts for big moves; all tables CSV export; every number labelled observed/estimated/connected with source.
- After DFS keys are added: run live verification of every DataForSEO endpoint used, fix field mappings, record cost per call in docs/PROVIDERS.md.
- (owner idea 2026-12-10, multi-platform visibility) Rank tracker engines: Google (default) + Bing (matters for Copilot) via DataForSEO; Yahoo/Yandex/Baidu available but off by default (not relevant for GCC). YouTube rank tracking for video keywords (DataForSEO YouTube SERP).
- Platform presence checklist per brand: website, Google Business Profile, Bing Places, YouTube, LinkedIn, Instagram, Facebook, X, TikTok, Wikidata — profile found?, name/description/link consistent with the site (sameAs), last activity date where public. Info only: DDSEO never posts to or manages social accounts, and shows no social "rankings" (no reliable data).
- "Where you can appear" view: one table per topic — Google, Bing, AI Overviews, ChatGPT, Gemini, Claude, Perplexity, YouTube — eligible / present / missing with the evidence.
- (owner idea 2026-12-11, "find once, fix on every client site") Agency cross-client issues: one view listing the same finding across all client workspaces (e.g. "missing canonical on product template" on 7 sites), with a shared fix guide and bulk "create action in every affected workspace".
- Redirect & 404 cleanup export: from broken links, 404s, chains and the migration map, generate ready 301 rules in nginx, Apache/.htaccess, Cloudflare bulk redirects CSV, Vercel/Netlify and the WordPress Redirection plugin CSV; chains collapsed to one hop; preview + approval queue, never applied automatically.
- Core Web Vitals fix list per page: from PSI/CrUX diagnostics, each slow page gets ordered fixes (image size/format, render-blocking CSS/JS, unused JS, font loading, LCP element) with estimated saving (labelled estimate).
- Duplicate fixes: duplicate titles/meta/URL variants get a suggested canonical target per group (approval queue).
- (owner idea 2026-12-11, agency audit process) Client audit report in 6 plain steps — 1 Crawl (errors, broken pages) · 2 Speed & mobile · 3 Titles & headings · 4 Content gaps (keywords, topics) · 5 Links & indexing · 6 Action plan (biggest wins first) — used for the free audit result page, the white-label PDF and the share link; each step = status, top 3 issues, one-line fix; agency logo/contact in header/footer.

- (owner idea 2026-12-11, AI search checklist) "AI search routine" page in C3: Weekly / Monthly / Quarterly task lists (Visibility, Content, Authority / Discoverability, Brand clarity, Trust / Authority building). Each task links to the DDSEO screen that does it and auto-ticks only from observed data (e.g. prompt run done this week, crawl OK this month); manual tick allowed, labelled "marked by user". Reminders via existing digest. No combined "AI visibility" score (formula rejected: no composite scores).
- AI crawler policy split: robots/WAF check per bot group — training (GPTBot, ClaudeBot, Google-Extended, CCBot, Applebot-Extended) vs search/retrieval (OAI-SearchBot, ChatGPT-User, Claude-SearchBot, Claude-User, PerplexityBot, Perplexity-User). Plain verdict "AI search can / cannot read you"; blocking training only is shown as a valid choice, not an error.
- Brand clarity (GEO, generated + evidence): per tracked model, how the AI describes the brand and each competitor (category, key claims, facts); flag wrong facts vs the user's "brand facts" sheet; concept gaps = topics competitors are linked to and the brand isn't. Correction workflow: wrong fact → list of source pages the AI cited → fix tasks (own site, profiles, listings) → re-check later.

- (owner idea 2026-12-11, GSC 10 reports) Map each report to a DDSEO screen, extend only where missing: Search performance (query/page/device/country, existing GSC collector) · Discover (new report; connected, no_data ≠ 0) · Page indexing reasons (existing URL Inspection queue; group by reason, not raw list) · URL inspection (existing) · Sitemaps (status, submitted vs indexed counts) · Links (external linking domains + top internal pages, connected) · Core Web Vitals (existing PSI list) · Crawl stats (Googlebot hits per day and status class from log upload; no GSC API for Crawl Stats, so label "from your logs") · Rich results (existing structured-data check, Product/Breadcrumb/Review) · Manual actions (owner-confirmed with date, existing). Add a "GSC monthly review" routine item in the C3 AI-search routine.

- (owner idea 2026-12-11, SEO cluster 01–07) Local SEO module (GBP profile checks, local listings and NAP consistency across directories, review monitoring, citation gaps; connected-only, no_data ≠ 0; Google Business Profile API needs OAuth + owner approval, so it's [S]). Off-page: backlink and mention monitoring, PR/guest-post target list (outreach only, no automation). Excluded with reason: forum/Q&A and social bookmarking spam, mass directory submission (Google spam policy; low value). Tools slide: DDSEO is the tool; no dependency on Ahrefs/Semrush/Surfer/Screaming Frog. On-page and technical items: already covered by the audit checks; add any missing ones to the audit list, not a new screen.

- (owner request 2026-12-11) Trial licence: a new account gets a 7-day auto-expiring trial licence after email verification (not at sign-up). Trial = Growth limits (3 projects, 2,000 pages, 300 keywords, 50 prompts, AED 60 spend cap). Expiry at exactly 7×24h from verification, enforced server-side (no cron needed to block access); after expiry the workspace drops to the free tier, data kept, no deletion. One trial per email and per company domain (reuse of the existing uniqueness rule). Shown as "Trial: N days left" with an Upgrade/enter-key CTA at day 5 and day 7. Admin: trial grants visible on Licences and Workspaces, extend or end early. Sign-up: email verification via Resend (not configured → build against an injected fake, log in docs/BLOCKERS.md; no trial granted until verified). [S]: auth and licence changes, negative tests (unverified user gets no trial; expired trial cannot exceed free limits; second trial rejected; trial cannot be extended by the user).

- (owner idea 2026-12-11, AI marketing glossary) Public /glossary page, en/ar, listing terms by group (search, how AI works, data, content, trust). Only terms DDSEO uses get a link to the screen that shows them (SEO, GEO, AEO, AIO, SERP, KG, schema, LLM, RAG, GSC, GA4, CWV, GDPR, CCPA, PII, E-E-A-T). Others (agentic commerce, MCP, A2A, UCP, ACP, SOC 2, LoRA, MoE, etc.) are listed as definitions only, not features. Lists stay in sync with the app's terms. No promises about these protocols.

- (owner idea 2026-12-11, 60-day SEO map) Use as the onboarding "first 60 days" plan for a new project, generated from the audit results, not fixed dates. Phases: 1 audit and research (crawl, index, keywords, mapping, competitor gaps) → 2 technical (CWV, mobile, crawl budget, schema, sitemap/robots) → 3 content and authority (refresh old content, topic clusters, AI Overview readiness, E-E-A-T, internal links, media alt, FAQs/entities) → 4 off-page and local (PR mentions, local signals, brand; outreach only, no link buying) → 5 growth (rankings/traffic tracking, low-performer fixes, conversions/ROI, next 60-day plan). Each step links to the DDSEO screen and shows observed status; no day estimates shown as promises (day counts are planning targets, labelled).

- (owner choice 2026-12-11) Apply Theme C (Fresh emerald) per docs/DESIGN.md to app, public site and admin, as one UI chunk. Haiku. Tests: contrast check on new tokens, visual nav-smoke. Ships in the next chunk's deploy.

- (owner request 2026-12-11, polish pass) Attractive, professional, easy-to-use features, all on Theme C: (1) one-click "Fix this" on every finding opening the fix steps with copy-ready code/text; (2) Overview "Today" card: top 3 actions, one tap each; (3) Command palette (Ctrl K) for every page and action; (4) Shareable report links with agency logo and expiry; (5) Empty states that show the next step, not blank screens; (6) Progress rings and before/after cards on fixes verified; (7) Mobile bottom nav for the app; (8) Plain-language tooltips on every metric; (9) Print-ready PDF report button. [S] for share links (auth/expiry). Tests: nav-smoke + axe contrast; no new composite scores.

## Public site upgrade (owner request 2026-12-10, plan §2V) — build with Post-launch P1, en/ar, draft banner where claims need owner review
- Home: hero with real product screenshot (demo workspace), "How it works" (add site → crawl → fix → verify), "Why DDSEO" (evidence for every finding, no made-up scores, Arabic-first, verified fixes, AI + Google in one place), module grid with Live/Needs connection status, licence CTA.
- Module pages: one per module with screenshot, what it measures, data source + information class, sample finding, CTA.
- Free mini-tools (no sign-up, rate-limited, each ends with "Request a free licence key"): AI-crawler robots.txt checker, schema/JSON-LD validator, hreflang checker, title/meta preview (Google + AI answer style), llms.txt viewer (no ranking claim), page speed snapshot (PSI when key set).
- Sample report page: anonymised PDF/HTML from the demo workspace.
- For agencies page: multi-client workspaces, white-label reports, client share links, team roles.
- UAE/GCC page: Arabic + English tracking, local SEO, UAE PDPL-aware data handling.
- Pricing/licence page: free 90-day licence now, what's included, limits, "paid plans coming" (no prices shown until owner approves).
- Data sources & methodology: provider list (DataForSEO, Google APIs, Bing, Clarity, Anthropic), information classes, what DDSEO never claims.
- Resources: guides (SEO vs AEO vs GEO, AI crawler access, Arabic SEO basics, Old vs new SEO), each en/ar, marked draft for owner review; changelog page from release notes; status page (uptime of ddotsseo.com + API).
- FAQ page with real questions (FAQPage schema for machine readability only).
- Contact: form (to admin@ddotsseo.com via Resend), WhatsApp click-to-chat button (owner number set in admin settings), newsletter opt-in (double opt-in).
- Own SEO: per-page title/meta, Open Graph images, sitemap.xml, robots.txt, hreflang en/ar, Organization + SoftwareApplication JSON-LD, fast Core Web Vitals; no fake testimonials, ratings or logos.

## Post-launch P2 (owner request 2026-12-10, plan §2T) — after P1, same Actions pipeline
- Site change monitor: daily light check of key pages; alert on changed title/meta/robots/canonical/noindex, status code, schema removed, SSL/domain expiry; uptime ping every 5 min (own host only, rate-limited).
- Site migration assistant: old→new URL redirect map builder (path + title + content similarity), pre/post migration crawl comparison, lost-traffic risk list from GSC.
- Content checker: paste a draft or URL → checklist (answer-first, question headings, entities vs top results, schema suggestion, Arabic RTL/dir checks); no score.
- Opportunity sizing: estimated extra clicks if a keyword moves to positions 1–3 (CTR curve, labelled estimated); sorts actions by opportunity.
- Competitor watch: new competitor pages, rank jumps, new AI citations for competitors — weekly digest section.
- Actions board: Kanban (todo/in progress/verify/done), due dates, comments, assignee; export to CSV, Trello, Asana, Jira (webhook/CSV).
- Exports: CSV on every table; scheduled export to Google Sheets (Google OAuth); Looker Studio-friendly CSV endpoint.
- Integrations: Slack, Microsoft Teams and Google Chat alert webhooks; outgoing webhooks (finding.created, crawl.completed, rank.changed) for Zapier/Make.
- Public API: per-workspace API keys, read endpoints for projects, findings, ranks, AI metrics; rate limits per licence; OpenAPI docs page.
- Arabic-first checks: dir/lang attributes, Arabic font loading, mixed Arabic/Latin numerals, transliterated brand variants in keyword and AI tracking.
- Usage meter for customers: pages, keywords, prompts, provider spend vs licence limits.
- Search update timeline: curated Google core/spam update dates as chart markers (owner-editable list).
- Chrome extension (MV3): one-click on-page check of the current tab (meta, headings, schema, AI-crawler robots, hreflang) + "open in DDSEO"; no data stored without sign-in.
- PWA: installable app with push notifications for alerts.
- Referral: users earn an extra 30 days on their licence when an invited company redeems a key.
