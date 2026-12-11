// PreToolUse Bash hook: blocks destructive/shared-VPS-unsafe commands (CLAUDE.md hard rules). Reads the tool-input JSON on stdin; exit 2 + one-line reason = block, exit 0 = allow.
import { readFileSync } from "node:fs";
import { pathToFileURL } from "node:url";

const flagsOf = (s) => s.split(/\s+/).filter((t) => /^-/.test(t));
/** Returns a reason string when the command must be blocked, else null. Pure (unit-tested). */
export function check(cmd) {
  if (typeof cmd !== "string") return null;
  for (const m of cmd.matchAll(/(?:^|[\s;&|("'`])rm\b([^;&|\n"')`]*)/g)) if (flagsOf(m[1]).some((f) => /^--recursive$/.test(f) || /^-[a-zA-Z]*[rR][a-zA-Z]*$/.test(f))) return "recursive rm is blocked (needs explicit owner confirmation)";
  if (/\bgit\b[^;&|\n]*\breset\b[^;&|\n]*--hard/.test(cmd)) return "git reset --hard is blocked";
  if (/\bgit\b[^;&|\n]*\bclean\b/.test(cmd)) return "git clean is blocked";
  for (const m of cmd.matchAll(/\bgit\b[^;&|\n]*\bpush\b([^;&|\n]*)/g)) if (flagsOf(m[1]).some((f) => f === "--force" || f === "--force-with-lease" || f.startsWith("--force-with-lease=") || /^-[a-zA-Z]*f[a-zA-Z]*$/.test(f)) || /(^|\s)\+\S/.test(m[1])) return "git push --force / +refspec is blocked";
  if (/\bdocker\b[^;&|\n]*\bprune\b/.test(cmd) || /\bdocker\s+system\b/.test(cmd)) return "docker prune / docker system is blocked (shared VPS)";
  if (/\bpm2\b/.test(cmd)) return "pm2 is blocked (shared VPS)";
  if (/\brestart\s+all\b/.test(cmd)) return "restart all is blocked";
  for (const m of cmd.matchAll(/\bdocker[ -]compose\b([^;&|\n]*)/g)) if (/\bdown\b/.test(m[1])) {
    if (/(^|\s)(-v|--volumes)(\s|$)/.test(m[1])) return "docker compose down -v is blocked";
    if (!/(^|\s)(-p|--project-name)[\s=]ddseo(\s|$)/.test(m[1])) return "docker compose down needs -p ddseo";
  }
  if (/\bcertbot\b[^;&|\n]*--nginx/.test(cmd)) return "certbot --nginx is blocked (use certonly --webroot)";
  if (/\b(systemctl|service)\s+(restart\s+nginx|nginx\s+restart)\b/.test(cmd)) return "nginx restart is blocked (reload only after nginx -t)";
  if (/\bgh\s+run\s+(view|list)\b/.test(cmd) && (/(^|[;&|(\s])(while|until|for)\s/.test(cmd) || /(^|[;&|(\s])(watch|sleep)\s/.test(cmd))) return "never poll deploys in a loop: one blocking `gh run watch <id> --exit-status`";
  return null;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  let cmd = "";
  try { cmd = JSON.parse(readFileSync(0, "utf8"))?.tool_input?.command ?? ""; } catch { process.exit(0); }
  const why = check(cmd);
  if (why) { console.error(`guard: ${why}`); process.exit(2); }
}
