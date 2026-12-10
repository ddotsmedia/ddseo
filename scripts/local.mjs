// pnpm local — one command: env, Postgres+Redis, migrate, seed, then api+worker+web with prefixed logs. Windows-safe (no bash).
import { spawn, spawnSync } from "node:child_process";
import { existsSync, readFileSync, writeFileSync, copyFileSync } from "node:fs";
import { randomBytes } from "node:crypto";

const run = (cmd, args, o = {}) => spawnSync(cmd, args, { stdio: "inherit", shell: process.platform === "win32", ...o });
const sh = (cmd) => { const r = spawnSync(cmd, { shell: true, encoding: "utf8" }); return (r.stdout ?? "").trim(); };
const must = (r, what) => { if (r.status !== 0) { console.error(`local: ${what} failed`); process.exit(1); } };

// 0) never use a host port that another local container publishes
const PORTS = [3010, 3001];
const published = spawnSync("docker", ["ps", "--format", "{{.Names}} {{.Ports}}"], { encoding: "utf8", shell: process.platform === "win32" }).stdout ?? "";
for (const l of published.split(String.fromCharCode(10))) for (const p of PORTS) if (new RegExp(`:${p}->`).test(l) && !l.startsWith("ddseo-")) { console.error(`local: port ${p} is published by another container (${l.split(" ")[0]}); not starting`); process.exit(1); }

// 1) .env
if (!existsSync(".env")) {
  copyFileSync(".env.example", ".env");
  let t = readFileSync(".env", "utf8");
  const set = (k, v) => { t = new RegExp(`^${k}=.*$`, "m").test(t) ? t.replace(new RegExp(`^${k}=.*$`, "m"), `${k}=${v}`) : t + `\n${k}=${v}`; };
  set("DATABASE_URL", "postgres://ddseo_app:devapp@localhost:5440/ddseo");
  set("DB_OWNER_URL", "postgres://ddseo_owner:devowner@localhost:5440/ddseo");
  set("TOKEN_ENC_KEY", randomBytes(32).toString("hex"));
  set("BETTER_AUTH_SECRET", randomBytes(32).toString("hex"));
  set("API_PORT", "3001"); set("WEB_URL", "http://localhost:3010"); set("API_URL", "http://localhost:3001");
  set("BETTER_AUTH_URL", "http://localhost:3010"); set("WEB_ORIGINS", "http://localhost:3010");
  set("API_INTERNAL_URL", "http://127.0.0.1:3001"); set("REPORT_PDF", "1"); set("ADMIN_EMAILS", "demo@ddseo.local"); set("ADMIN_REQUIRE_2FA", "0");
  set("EVIDENCE_DIR", process.cwd().split("\\").join("/") + "/data/evidence");
  writeFileSync(".env", t);
  console.log("local: created .env");
}
for (const l of readFileSync(".env", "utf8").split(/\r?\n/)) { const m = /^([A-Z0-9_]+)=(.*)$/.exec(l); if (m && !(m[1] in process.env)) process.env[m[1]] = m[2]; }

// 2) Postgres + Redis (own compose project only)
must(run("docker", ["compose", "-p", "ddseo-dev", "-f", "infra/compose/docker-compose.dev.yml", "up", "-d", "--wait"]), "docker compose up");

// 3) build workspace libs, roles/migrations
must(run("pnpm", ["exec", "turbo", "run", "build", "--filter=@ddseo/*", "--filter=!@ddseo/web"]), "build");
must(run("pnpm", ["db:migrate"]), "migrate");

// 4) seed demo data (idempotent)
must(run("pnpm", ["--filter", "@ddseo/worker", "seed"]), "seed data");

// 5) dev servers
const procs = [
  ["api", ["--filter", "@ddseo/api", "dev"]],
  ["worker", ["--filter", "@ddseo/worker", "dev"]],
  ["web", ["--filter", "@ddseo/web", "dev"]],
].map(([name, args]) => {
  const p = spawn("pnpm", args, { shell: process.platform === "win32", env: process.env });
  const pipe = (s) => s.on("data", (d) => String(d).split(/\r?\n/).filter(Boolean).forEach((l) => console.log(`[${name}] ${l}`)));
  pipe(p.stdout); pipe(p.stderr);
  p.on("exit", (c) => console.log(`[${name}] exited ${c}`));
  return p;
});

// 6) demo user via the API, then membership
const base = "http://127.0.0.1:3001";
for (let i = 0; i < 90; i++) { try { if ((await fetch(`${base}/api/health`)).ok) break; } catch {} await new Promise((r) => setTimeout(r, 1000)); }
await fetch(`${base}/api/auth/sign-up/email`, { method: "POST", headers: { "content-type": "application/json", origin: "http://localhost:3010" }, body: JSON.stringify({ email: "demo@ddseo.local", password: "Demo12345!", name: "Demo" }) }).catch(() => {});
run("pnpm", ["--filter", "@ddseo/worker", "seed", "member", "demo@ddseo.local"]);
console.log("local: api http://localhost:3001, web http://localhost:3010 — demo@ddseo.local / Demo12345!");
const stop = () => procs.forEach((p) => p.kill());
process.on("SIGINT", stop); process.on("SIGTERM", stop);
