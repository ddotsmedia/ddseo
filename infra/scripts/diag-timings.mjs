// Read-only: sign in as the Smoke user and time the API calls the Overview page makes (status + ms). Never prints secrets.
const BASE = process.env.BASE ?? "http://localhost:3010";
const r = await fetch(`${BASE}/api/auth/sign-in/email`, { method: "POST", headers: { "content-type": "application/json", origin: BASE }, body: JSON.stringify({ email: process.env.SMOKE_EMAIL, password: process.env.SMOKE_PASSWORD }) });
if (!r.ok) { console.log("sign-in failed", r.status); process.exit(1); }
const cookie = (r.headers.getSetCookie?.() ?? []).map((c) => c.split(";")[0]).join("; ");
const get = async (p, org) => { const t = Date.now(); const x = await fetch(`${BASE}${p}`, { headers: { cookie, ...(org ? { "x-org-id": org } : {}) } }); const body = await x.text(); console.log(x.status, `${Date.now() - t}ms`, p.replace(/[0-9a-f-]{36}/g, ":id")); return { status: x.status, body }; };
const orgs = JSON.parse((await get("/api/orgs")).body); const org = orgs[0]?.id;
const prj = JSON.parse((await get("/api/projects", org)).body); const pid = prj[0]?.id;
if (!pid) { console.log("no project"); process.exit(1); }
for (const p of ["three-questions", "easy?lang=en", "onboarding-checklist", "overview", "actions", "action-suggestions"]) await get(`/api/projects/${pid}/${p}`, org);
