# Blockers (missing credentials / external items; work continues around them)
- 2026-11-27 GitHub: repo ddotsmedia/ddseo not created, no git init, no push. Permission classifier denied the `git init && commit && gh repo create --private --push` step. Needs owner to allow it (or run it). Blocks S1 "CI green on GitHub" and S0 secrets.
- 2026-11-27 Benchmark small domains (README requires them) not supplied; no verifiable list. Owner to provide.
- 2026-11-27 [S] items skipped (Haiku session): vps-audit, Google OAuth/deploy, S2 apps/api (Sonnet-only).
- 2026-12-09 GitHub repo created by owner: https://github.com/ddotsmedia/ddseo — remaining: git init + first push (RUN.md S0).
- 2026-12-09 apps/web: standalone output needs Linux (Windows symlink EPERM); re-enable in Dockerfile task.
- 2026-12-09 S0 git init/push not run: repo not initialised in this workspace (no .git). Owner must allow git init + push (permission-gated). Blocks S1 CI check.
- 2026-12-09 S0 secrets VPS_HOST/VPS_USER/VPS_SSH_KEY: no values supplied; not set. Needs owner-provided values (or gh secret set by owner).
- 2026-12-09 git push: plain 'git push' hangs in this environment (Windows credential-manager prompt). Workaround used for the push: git -c credential.helper= -c 'credential.helper=!gh auth git-credential' push origin main (per command, no config change).
