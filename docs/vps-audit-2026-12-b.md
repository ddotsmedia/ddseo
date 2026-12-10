# VPS audit (re-run) - production VPS, 2026-12-10 - verdict: NO-GO

Read-only, run by Claude Code (Sonnet) over SSH. Nothing was changed on the server. Allowed read-only commands only; no `du` over Docker trees (`docker system df` used instead); no `pm2` command (CLAUDE.md). Per-site detail (names, ports, containers) is in `docs/private/` (gitignored).

Server local time at start: Thu 2026-12-10 15:39 (+04), timezone Asia/Dubai. Sampling window 15:39-16:50 (71 min).
Quiet hour (server-local 01:00-06:00)? **No.** Sampling ran in the afternoon, a busy period. Next quiet window: tonight 2026-12-11 01:00-06:00 Asia/Dubai (2026-12-10 21:00-02:00 UTC).

## GO / NO-GO
| Criterion | Required | Measured | Result |
| --- | --- | --- | --- |
| Free disk | >= 30 GB | 47.3 GB free (159.6 of 206.9 GB used, 78%) | pass |
| Disk growth | <= 2 GB/day | +24.4 MB in 71 min = about 0.5 GB/day (60-minute extrapolation; series is noisy, +/-20 MB between samples) | pass (indicative) |
| Available RAM | >= 4 GB | 8,842 MB at start, 8,292 MB at end (swap 6.0 of 8.2 GB used) | pass (swap pressure noted) |
| 15-min load | < 0.7 x nproc = 2.8 | 3.53 to 5.82 across samples, 3.99 at end (nproc = 4) | **fail** |
| Ports 3040/3041 free | free everywhere | free in `ss`, no Docker publish, no nginx proxy_pass | pass |
| ddseoddseo.com in no nginx file | none | none found in /etc/nginx | pass |
| DNS -> the server IP | A record | `ddseoddseo.com` and `www` return NXDOMAIN (server resolver and 8.8.8.8) | **fail** |

**Overall: NO-GO.** Failing lines: 15-min load (3.5-5.8 vs 2.8 allowed; sampled outside the quiet window, so re-measure 01:00-06:00 before concluding it is structural) and DNS (no record).

## Chosen ports
3040 (web) and 3041 (api). 3040-3043 are free; 3050 is in use (fallback 3050/3051 unavailable).

## Sampled series (disk free GB decimal; load 1/5/15 min; nproc 4)
| Time (+04) | Free GB | Used bytes delta vs first | load1 | load5 | load15 |
| --- | --- | --- | --- | --- | --- |
| 15:39 | 47.278 | 0 | 6.43 | 6.02 | 5.82 |
| 15:49 | 47.259 | +18.9 MB | 2.08 | 3.33 | 4.51 |
| 15:59 | 47.240 | +37.5 MB | 2.61 | 2.93 | 3.81 |
| 16:09 | 47.220 | +57.6 MB | 3.47 | 4.30 | 4.45 |
| 16:19 | 47.255 | +22.9 MB | 3.62 | 3.93 | 4.20 |
| 16:29 | 47.237 | +40.9 MB | 2.71 | 2.89 | 3.53 |
| 16:39 | 47.219 | +58.9 MB | 4.45 | 4.19 | 3.95 |
| 16:49 | 47.253 | +24.1 MB | 4.11 | 4.01 | 4.00 |
| 16:50 | 47.253 | +24.4 MB | 3.96 | 3.98 | 3.99 |

Growth: +24.4 MB over 71 min, extrapolated about 0.5 GB/day (60-minute extrapolation, includes log/cache churn that can fall back; daily peaks may differ). Load trend: 15-minute load fell from 5.8 to about 4.0 and flattened, always above the 2.8 limit; load is steady at about 1 per vCPU.

## Findings by step
| Step | Result |
| --- | --- |
| 1 Disk | 47.3 GB available. `docker system df` start and end identical: images 29.4 GB (6.7 GB reclaimable), containers 1.7 GB, volumes 3.0 GB, build cache 5.7 GB. |
| 2 Memory/CPU | 16 GB RAM, 4 vCPU, 8 GB swap (6.0 GB used). Available RAM 8.3-8.8 GB. Top CPU: node/next-server workers of other sites, dockerd, a security agent. |
| 3 Docker | 54 containers (48 running), 65 volumes, 27+ compose-managed sites. No ddseo containers. |
| 4 PM2 | skipped: CLAUDE.md forbids every `pm2` command. Ports taken from `ss` and Docker. |
| 5 Ports | about 60 listening ports. 3040-3043 free; 3050 taken. |
| 6 nginx | `grep -rl ddseoddseo /etc/nginx` returns none; no proxy_pass to 3040-3043. |
| 7 TLS | 27 certbot certificates, none for ddseoddseo.com. |
| 8 DNS | NXDOMAIN for apex and www. |
| 9 Absent | no ddseo-* containers, no ddseo_net, no ddseo_pg/ddseo_redis volumes, no /opt/ddseo. |

## To reach GO
1. Owner: create A records for ddseoddseo.com and www -> the server IP.
2. Re-measure the 15-min load in the quiet window (01:00-06:00 Asia/Dubai). If it is still above 2.8 (4 vCPU), the load is structural (other sites): owner decides whether to free capacity or use another host.
