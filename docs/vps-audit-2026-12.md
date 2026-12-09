# VPS audit — srv988590 (194.164.151.202), 2026-12-09 — verdict: NO-GO

Read-only, run by Claude Code (Sonnet) over SSH. Commands from docs/vps-audit-spec.md only. Nothing was changed on the server.
Detailed per-site output (names, ports, containers) is kept out of this public repo in `docs/private/` (gitignored, owner copy).

## GO / NO-GO
| Criterion | Required | Measured | Result |
| --- | --- | --- | --- |
| Free disk | ≥ 30 GB | 44.2 GB free (149 GB of 193 GB used, 78%) | pass |
| Disk growth | ≤ 2 GB/day | not measured over 60 min; one 8-minute sample showed +24.8 MB (≈ 4.4 GB/day if linear, indicative only) | unmeasured, likely fail |
| Available RAM | ≥ 4 GB | 7,165 MB available (swap 5,191 of 8,191 MB in use) | pass (swap pressure noted) |
| 15-min load | < 0.7 × nproc = 2.8 | 6.6 at start, 6.9 at the end (nproc = 4) | **fail** |
| Ports free everywhere | 3040/3041 | free in `ss`, no Docker publish, no nginx proxy_pass | pass |
| ddseoddseo.com in no nginx file | none | none found in /etc/nginx | pass |
| DNS → 194.164.151.202 | A record | `ddseoddseo.com` and `www.ddseoddseo.com` do not resolve (NXDOMAIN from the local resolver) | **fail** |

Failing lines: 15-min load (6.9 vs 2.8 allowed) and DNS (no record yet). Disk growth is unmeasured.

## Chosen ports
3040 (web) and 3041 (api). 3040-3043 are free; 3050 is in use, so the 3050/3051 fallback is not available.

## Findings by step
| Step | Result |
| --- | --- |
| 1 Disk | 45 GB available. `/var/log` 2.0 GB. Docker (via `docker system df`): images 29.4 GB (6.7 GB reclaimable), containers 2.3 GB, volumes 3.0 GB, build cache 5.7 GB. The spec's `du` over `/var/lib/docker` was too slow on this host and was abandoned (see note). |
| 2 Memory/CPU | 16 GB RAM, 4 vCPU, 8 GB swap. Load average ~10 during the audit (my own `du` contributed). |
| 3 Docker | 54 containers (49 running), 65 volumes, many compose projects. No ddseo containers. |
| 4 PM2 | skipped: CLAUDE.md forbids every `pm2` command on this host. Ports were taken from `ss` and Docker instead. |
| 5 Ports | about 60 listening ports. 3040-3043 free. |
| 6 nginx | 82 distinct server names across the enabled config. No file mentions ddseoddseo. |
| 7 TLS | 27 certbot certificates. None for ddseoddseo.com. |
| 8 DNS | no record for ddseoddseo.com or www. |
| 9 Absent | no ddseo-* containers, no ddseo_net, no ddseo_pg/ddseo_redis volumes, no /opt/ddseo. |

## Side effect to know about
The spec's `du -sh /var/lib/docker ...` ran for 8+ minutes on this host and kept running after I closed the SSH session. The spec forbids `kill`, so I left it to finish; it is a read-only, one-off process and adds IO load only until it ends. Future runs should use `docker system df` instead of `du` on `/var/lib/docker`.

## To reach GO
1. Point DNS for ddseoddseo.com and www to 194.164.151.202 (owner, at the registrar).
2. Re-run the audit when the server is quieter: the 15-min load must be under 2.8 (nproc 4). If the load is structural (other sites), the owner must decide whether to free capacity or use another host.
3. Measure disk growth over 60 minutes.
