# Phase 0 — read-only VPS audit (Claude Code, model: Sonnet)
TASK: Read-only capacity and conflict audit of srv988590 (194.164.151.202) for Docker project "ddseo". ZERO changes.
TOKEN RULES: concise commands, minimal output, findings to file.
HARD STOPS: rm, mv, kill, any pm2 verb except list/jlist, docker stop/rm/prune/down/restart/run, systemctl restart/reload, nginx -s, certbot non-read verbs, git reset/clean/push, edits under /etc or /opt.

1. Disk: `df -h /`; `du -sh /var/lib/docker /var/lib/containerd /opt /home /var/log 2>/dev/null`; repeat `df` after 60 min (growth rate).
2. Memory/CPU: `free -m; nproc; uptime; ps -eo pid,comm,%cpu,%mem --sort=-%cpu | head -15`
3. Docker: `docker ps --format '{{.Names}}\t{{.Image}}\t{{.Ports}}\t{{.Status}}'`; `docker stats --no-stream`; `docker network ls`; `docker volume ls`; `docker compose ls`
4. PM2: `pm2 jlist | jq -r '.[] | [.name,.pm2_env.status,.pm2_env.PORT // "-"] | @tsv'`
5. Ports: `ss -ltnp`
6. nginx: `nginx -T 2>/dev/null | grep -E 'server_name|listen|proxy_pass' | sort -u`; `grep -rl ddseoddseo /etc/nginx || echo none`
7. TLS: `certbot certificates`
8. DNS: `nslookup ddseoddseo.com`; `nslookup www.ddseoddseo.com`
9. Confirm absent: containers ddseo-*, network ddseo_net, volumes ddseo_pg/ddseo_redis, /opt/ddseo.
10. Pick first free pair from 3040/3041, 3042/3043, 3050/3051 (free in ss, PM2 env, docker ports, nginx proxy_pass).

GO only if: free disk ≥ 30 GB and growth ≤ 2 GB/day; available RAM ≥ 4 GB; 15-min load < 0.7 × nproc; ports free everywhere; ddseoddseo.com in no nginx file; DNS → 194.164.151.202.
OUTPUT: docs/vps-audit-YYYY-MM.md (tables per step, GO/NO-GO table with measured values, chosen ports, live sites + ports). Print only GO / NO-GO + failing lines.
