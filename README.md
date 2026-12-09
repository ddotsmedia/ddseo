# DDSEO

Search intelligence and execution platform: turn search evidence into prioritised work, reviewed changes, verified fixes and clear client reports.

## Status — Sprint 1 foundations (2026-11-27)
| Package | What it does | Tests |
| --- | --- | --- |
| `packages/shared` | Information classes, observation statuses, versioned AI metrics, priority score | 9 |
| `packages/db` | 5 SQL migrations: all core records, RLS (FORCEd), tenant-scoped composite FKs, provider registry | 9 (cross-tenant negative tests) |
| `packages/crawler` | Bounded crawler: SSRF guard (DNS-checked per hop), byte/time/page/depth caps, robots, sitemap, checkpoint/resume | 38 |
| `packages/audit-rules` | 12 deterministic rules, template grouping | 14 (fixture site) |
| `packages/providers` | Adapter contract with provenance + cost; DataForSEO rates | — |
| `apps/worker` | BullMQ crawl jobs → pages → observations → findings → technical verification; CLI | 7 (end-to-end thin slice) |

Next: Sprint 2 — API (NestJS + Better Auth), Site Health + Actions UI (en/ar), report snapshots, R2 evidence storage.

## Local development (Windows: D:\Websites\ddseo, Docker Desktop)
```bash
pnpm install
docker compose -f infra/compose/docker-compose.dev.yml up -d
cp .env.example .env      # set DATABASE_URL / DB_OWNER_URL / REDIS_URL (dev passwords: devowner / devapp)
pnpm build && pnpm db:migrate && pnpm test
pnpm --filter @ddseo/worker crawl audit https://ddotsmedia.com/ --max-pages 50
```

## Deploy
Manual `deploy` workflow only, after the Phase 0 read-only VPS audit (docs/vps-audit-spec.md) reports GO. See CLAUDE.md for the shared-VPS rules.

## Run locally
1. Install Node 22, pnpm 10 and Docker Desktop; run `pnpm install`.
2. `pnpm local` creates `.env`, starts Postgres/Redis (project `ddseo-dev`), migrates, seeds demo data, then starts api, worker and web.
3. Open http://localhost:3010 and sign in with `demo@ddseo.local` / `Demo12345!`.
4. Ports: web 3010, API 3001 (chosen to avoid other local containers; `pnpm local` refuses to start if another container publishes them). Google, Resend, R2 and PSI keys are optional; without them those features show "not connected".
5. Stop with Ctrl+C; data persists in the `ddseo_dev_pg` Docker volume.
