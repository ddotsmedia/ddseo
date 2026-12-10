# DDSEO — owner testing guide

Start everything with `pnpm local`, then open http://localhost:3010. Demo user: demo@ddseo.local / Demo12345! (also the platform admin). "Stub" = runs on recorded fixtures until the named key is added in `.env`.

## Signed-out (public site)
1. **Public home** — open `/en` while signed out. You land on `/en/welcome`: headline, three buttons, ten module cards (some marked "Coming soon"), data principles. Toggle العربية: page flips to RTL Arabic. Works without keys.
2. **Module pages** — click a module card (e.g. GEO, Local SEO). Shows tagline, points, "Available now" or "Coming soon". Works without keys.
3. **Methodology** — `/en/methodology`. Six sections (information classes, missing ≠ zero, audit, AI visibility, association not cause, llms.txt). Works without keys.
4. **Legal drafts** — footer links: Terms, Privacy (UAE PDPL), Refunds, Data retention. Each shows the amber "Draft — owner review" banner and `[Owner to …]` placeholders to complete. Works without keys.
5. **Free 50-page audit** — `/en/free-audit`, enter a public site (e.g. `example.com`). Spinner, then severity counts, top 10 issues, AI crawler access, and a "Request a free licence key" button. Max 3 audits per network address per day (then a friendly "try again" message). Private/local addresses are refused. Works without keys.
6. **Free AI visibility check** — `/en/free-ai-check`. Shows AI crawler access per bot, llms.txt, Organisation structured data, sitemap. The "AI answer sample" shows "Not run" — stub data until live AI answer sampling is enabled (DataForSEO key). Max 10 per day per address. Works without keys (except the sample).
7. **Free licence request** — `/en/request-licence`, enter an email. "Check your email". Without `RESEND_API_KEY` the page shows a dev-only link (stub email until RESEND_API_KEY is added; the mail is saved in `email_outbox`). Open the link: your key `DDSEO-XXXX-XXXX-XXXX` is shown once. A second request for the same email (or the same company domain) is refused. Turnstile: stub until `TURNSTILE_SECRET` + `NEXT_PUBLIC_TURNSTILE_SITE_KEY` are added (accepted automatically outside production).

## Signed-in app
8. **Overview** — `/en`: severity counts, "Sample data" badge on the demo project, AI readiness checks with per-bot rows, top actions. Works without keys.
9. **Site Health / finding detail / Actions** — click through; evidence and affected URLs shown. Works without keys.
10. **Projects** — `/en/projects`: add a project (duplicate domain → "A project for X already exists — open it"), rename and archive from its settings. Works without keys.
11. **Run crawl** — Overview → Run crawl on a real project. Works without keys.
12. **Keywords / GEO** — screens work; rank checks and AI answer collection are stub data until `DFS_LOGIN` + `DFS_PASSWORD` are added.
13. **Licence** — `/en/licence`: status, days left, limits with current usage (e.g. "Projects: 1 / 3"). Paste a key from step 7 (sign in with a different user/org, owner only) to redeem. Works without keys.
14. **Usage limits** — with an active licence: a 4th project, a keyword set that takes you over 300 keywords, or a cohort over 50 prompts is refused with "Your licence allows N … and you are using M". Archiving a project frees a slot. Workspaces without a licence are unlimited unless `REQUIRE_LICENCE=1`.
15. **Admin** — `/en/admin` (demo user): create a batch of keys (shown once, CSV), revoke / suspend / extend. `POST /api/admin/licence-reminders` sends due day-75/day-88/expiry emails (stub email until RESEND_API_KEY).
16. **Sign-up with email verification** — set `REQUIRE_EMAIL_VERIFICATION=1`; new accounts cannot sign in until they open the emailed link (stub email until RESEND_API_KEY; the link is in `email_outbox`). Google sign-in appears when `GOOGLE_CLIENT_ID`/`GOOGLE_CLIENT_SECRET` are set.

## Automated
`pnpm test` (unit + API + worker). `node apps/web/e2e/smoke.mjs` (browser smoke, needs `pnpm local` running; it cleans up what it creates).

## GEO and brand (signed in)
17. **GEO insights** — `/en/geo`, open a cohort's "Insights" (needs collected answers; stub data until `DFS_LOGIN`/`DFS_PASSWORD`): who AI answers cite (yours / competitors / other), citation gaps, buyer-journey coverage per stage (`—` = no answers, not 0%), and fact checks. Fact checks are candidates for review, not verdicts.
18. **Brand facts** — `/en/brand` (link on the GEO page): enter your confirmed facts and Save. sameAs problems show in amber. "Generate draft" shows JSON-LD and llms.txt built only from what you entered; nothing is published. Works without keys.
19. **Prompt ideas** — same page: category + audience (+ city, language) → "best X for Y" prompts you can paste into a cohort. Works without keys.

## Acceptance gates
20. `pnpm --filter @ddseo/acceptance test` — the 8 Blueprint §12 gates (see docs/ACCEPTANCE.md for what each proves and what still needs people). Needs the local database running and the env from `pnpm local`. Works without provider keys.
21. **Keywords after an outage** — if a rank check fails, the rank cell shows "Unavailable" plus the last valid rank and date (not a zero).
22. **Expiry deletion** — an expired workspace gets a notice email 5 days before day 30 and its data is deleted on day 30 (files, tenant rows; the organisation, members and audit trail stay). Runs hourly inside the API only when `DB_OWNER_URL` is set (otherwise notices go out and nothing is deleted). A renewal or a suspension stops it. Tested with `pnpm --filter @ddseo/api exec vitest run src/retention.test.ts`; emails are stub until RESEND_API_KEY.
23. **Goals and outcomes** — `/en/kpis`: add a target (e.g. search clicks 5000); its starting value is recorded now ("—" when there is no data yet, never 0). Each target shows start → now → target, a progress bar and a state (met / in progress / behind after the due date / no data). "Action outcomes" lists verified fixes with average daily clicks 28 days before vs after (observing until 28 days have passed), always labelled "association, not proven cause". Search clicks need Google Search Console connected (stub data until GOOGLE_* keys); findings KPIs work after a crawl.
24. **Entity check** — `/en/brand` → "Check entities" (save brand facts first). Wikidata is checked live (no key); Google Knowledge Graph shows "Not set up" until `KG_API_KEY` is added. Only the brand name is sent. One check per minute. The checklist reminds you that DDSEO never edits Wikidata or Reddit.
25. **Refresh queue** — `/en/actions`, bottom section: content decay (needs Search Console), rank loss (needs rank checks, DFS keys), outdated claims (AI answers that contradict your brand facts). Empty until those inputs exist; "Candidates, not verdicts".
26. **Overview severity and suggestions** — `/en` (Overview): each severity card shows **pages affected** (a page hit by several rules counts once) with the rule count underneath. While a crawl runs, the last completed crawl's numbers stay with a "New crawl in progress" note. "Suggested actions" lists the top 5 open findings that have no action yet; "Accept" turns one into an action (it then leaves the list). A crawl is marked failed with a reason only when it makes no page progress for 10 minutes (a heartbeat the worker updates on every saved page; total duration does not matter). This is checked on page load and by an every-5-minutes sweep when `DB_OWNER_URL` is set. Works without keys.
27. **Tests never touch your dev data** — `pnpm test` creates/uses a separate database `ddseo_test` (and Redis db 1), so your projects (e.g. suqly) are never changed by tests. Running vitest directly against the dev database is refused with a clear message. Your dev data lives in `ddseo`; to inspect it with psql use the `postgres` superuser (the owner role is also bound by row security and shows 0 rows).
28. **Visitor behaviour (Clarity)** — `/en/behaviour`: paste a Clarity project API token (Clarity → Settings → Data export) → "Connect Clarity" → "Fetch data". Table of pages ranked by rage clicks then dead clicks (last 3 days); "—" = Clarity did not report it (not zero). Refreshing twice within a day is refused (Clarity allows only a few requests a day). A rejected token shows "paste a new one". Stub: only fixtures are tested until you paste a real token; field names in Clarity's live response must be confirmed (docs/BLOCKERS.md).
