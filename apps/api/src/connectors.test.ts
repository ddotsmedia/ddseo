import { describe, it, expect, beforeAll, afterAll } from "vitest";
import request from "supertest";
import pg from "pg";
import { randomUUID } from "node:crypto";
import { withTenant } from "@ddseo/db";
import { signState } from "@ddseo/shared";
import { openTokens } from "@ddseo/providers";
import { createApp } from "./app.js";
import type { GoogleDeps } from "./connectors.controller.js";
import type { CollectJobData, CollectQueue, CrawlQueue } from "./queue.js";

const url = process.env.DATABASE_URL;
const d = url ? describe : describe.skip;
const ORIGIN = "http://localhost:3000";
const PASSWORD = "correct-horse-battery";
const KEY = Buffer.alloc(32, 5);
const GSC = "https://www.googleapis.com/auth/webmasters.readonly";
const GA4 = "https://www.googleapis.com/auth/analytics.readonly";

d("api: Google connectors (OAuth, encrypted tokens, revoke, tenant isolation)", () => {
  const pool = new pg.Pool({ connectionString: url });
  const calls: { url: string; body: string }[] = [];
  let tokenResponse: () => Response = () => new Response(JSON.stringify({ access_token: "ya29.ACCESS", refresh_token: "1//REFRESH", expires_in: 3600, scope: `${GSC} ${GA4}` }), { status: 200 });
  let revokeOk = true;
  const fetchFn = (async (u: string, init?: RequestInit) => {
    calls.push({ url: u, body: String(init?.body ?? "") });
    if (u.endsWith("/token")) return tokenResponse();
    if (u.endsWith("/revoke")) return new Response("{}", { status: revokeOk ? 200 : 400 });
    return new Response("{}", { status: 404 });
  }) as unknown as GoogleDeps["fetchFn"];
  const cfg = { clientId: "cid", clientSecret: "csecret", redirectUri: "http://localhost:3001/api/connectors/google/callback" };
  const queue: CrawlQueue = { async enqueue() {} };
  const collectJobs: CollectJobData[] = [];
  const collectQueue: CollectQueue & { fail: boolean } = { fail: false, async enqueue(j) { if (this.fail) throw new Error("redis down"); collectJobs.push(j); } };

  let app: Awaited<ReturnType<typeof createApp>>;
  let http: ReturnType<typeof request>;
  let unconfigured: Awaited<ReturnType<typeof createApp>>;

  async function signUp(label: string) {
    const res = await http.post("/api/auth/sign-up/email").set("Origin", ORIGIN).send({ email: `${label}-${randomUUID()}@test.local`, password: PASSWORD, name: label });
    expect(res.status).toBe(200);
    return { cookie: (res.headers["set-cookie"] as unknown as string[]).map((c) => c.split(";")[0]).join("; "), userId: res.body.user.id as string };
  }
  const as = (u: { cookie: string }, orgId: string) => ({ Cookie: u.cookie, Origin: ORIGIN, "x-org-id": orgId });
  const mkOrg = async (u: { cookie: string }, name: string) => (await http.post("/api/orgs").set({ Cookie: u.cookie, Origin: ORIGIN }).send({ name })).body.id as string;
  const mkProject = async (u: { cookie: string }, org: string) => (await http.post("/api/projects").set(as(u, org)).send({ name: "site", rootUrl: "https://site.test/" })).body.id as string;

  let A: { cookie: string; userId: string }, B: { cookie: string; userId: string }, V: { cookie: string; userId: string };
  let orgA: string, orgB: string, projA: string, projB: string;

  beforeAll(async () => {
    app = await createApp(pool, { queue, collectQueue, google: { cfg, fetchFn, key: () => KEY } });
    await app.init();
    http = request(app.getHttpServer());
    unconfigured = await createApp(pool, { queue, collectQueue, google: { cfg: null, fetchFn, key: () => KEY } });
    await unconfigured.init();
    [A, B, V] = [await signUp("a"), await signUp("b"), await signUp("v")];
    [orgA, orgB] = [await mkOrg(A, "Agency A"), await mkOrg(B, "Agency B")];
    [projA, projB] = [await mkProject(A, orgA), await mkProject(B, orgB)];
    await withTenant(orgA, (db) => db.query("INSERT INTO memberships (org_id, user_id, role) VALUES ($1,$2,'client_viewer')", [orgA, V.userId]), pool);
  });
  afterAll(async () => { await app.close(); await unconfigured.close(); await pool.end(); });

  const start = (u: { cookie: string }, org: string, proj: string, services?: string[]) =>
    http.post(`/api/projects/${proj}/connectors/google/start`).set(as(u, org)).send(services ? { services } : {});
  const stateFrom = (authUrl: string) => new URL(authUrl).searchParams.get("state")!;
  const callback = (u: { cookie: string }, state: string, code = "auth-code") =>
    http.get("/api/connectors/google/callback").query({ code, state }).set({ Cookie: u.cookie, Origin: ORIGIN });

  it("start: 503 when Google is not configured", async () => {
    const res = await request(unconfigured.getHttpServer()).post(`/api/projects/${projA}/connectors/google/start`).set(as(A, orgA)).send({});
    expect(res.status).toBe(503);
    expect(res.body.message).toBe("google_not_configured");
  });

  it("start: returns a read-only offline consent URL carrying signed state; no secret in the URL", async () => {
    const res = await start(A, orgA, projA);
    expect(res.status).toBe(201);
    const u = new URL(res.body.authUrl);
    expect(u.origin + u.pathname).toBe("https://accounts.google.com/o/oauth2/v2/auth");
    expect(u.searchParams.get("scope")).toBe(`${GSC} ${GA4}`);
    expect(u.searchParams.get("access_type")).toBe("offline");
    expect(res.body.authUrl).not.toContain("csecret");
    expect((await start(A, orgA, projA, ["gmail"])).status).toBe(400);
  });

  it("start: viewers cannot connect; another org's project looks like not found", async () => {
    expect((await start(V, orgA, projA)).status).toBe(403);
    expect((await start(A, orgA, projB)).status).toBe(404);   // projB belongs to org B
    expect((await start(B, orgA, projA)).status).toBe(403);   // B is not a member of org A
  });

  let connectorId: string;
  it("callback: stores the connector with encrypted tokens and never echoes them", async () => {
    const state = stateFrom((await start(A, orgA, projA)).body.authUrl);
    const res = await callback(A, state);
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ status: "connected", scopes: [GSC, GA4] });
    expect(JSON.stringify(res.body)).not.toContain("REFRESH");
    connectorId = res.body.id;

    const row = (await withTenant(orgA, (db) => db.query("SELECT token_ciphertext, status, project_id FROM connectors WHERE id = $1", [connectorId]), pool)).rows[0];
    expect(row.project_id).toBe(projA);
    expect((row.token_ciphertext as Buffer).toString("latin1")).not.toContain("REFRESH");
    expect(openTokens(row.token_ciphertext, KEY, connectorId).refreshToken).toBe("1//REFRESH");
    const exchange = calls.find((c) => c.url.endsWith("/token"))!;
    expect(exchange.body).toContain("grant_type=authorization_code");
  });

  it("callback: rejects a tampered state, someone else's state, and a Google error", async () => {
    const good = stateFrom((await start(A, orgA, projA)).body.authUrl);
    expect((await callback(A, good.slice(0, -2) + "xx")).status).toBe(400);
    expect((await callback(B, good)).status).toBe(403);            // B tries to complete A's flow
    const forged = signState({ orgId: orgA, projectId: projA, userId: B.userId, services: ["gsc"] }, Buffer.alloc(32, 9));
    expect((await callback(B, forged)).status).toBe(400);          // signed with the wrong key
    expect((await http.get("/api/connectors/google/callback").query({ error: "access_denied", state: good }).set({ Cookie: A.cookie, Origin: ORIGIN })).status).toBe(400);
    expect((await http.get("/api/connectors/google/callback").query({ code: "x", state: good })).status).toBe(401); // no session
  });

  it("callback: a user who lost write access in that org is refused", async () => {
    const state = signState({ orgId: orgA, projectId: projA, userId: V.userId, services: ["gsc"] }, KEY);
    expect((await callback(V, state)).status).toBe(403);
  });

  it("callback: Google rejecting the code is a 400, an outage is a 503", async () => {
    const state = stateFrom((await start(A, orgA, projA)).body.authUrl);
    tokenResponse = () => new Response(JSON.stringify({ error: "invalid_grant" }), { status: 400 });
    expect((await callback(A, state)).status).toBe(400);
    tokenResponse = () => new Response(JSON.stringify({ error: "backend_error" }), { status: 500 });
    expect((await callback(A, state)).status).toBe(503);
    tokenResponse = () => new Response(JSON.stringify({ access_token: "ya29.ACCESS", refresh_token: "1//REFRESH", expires_in: 3600, scope: `${GSC} ${GA4}` }), { status: 200 });
  });

  it("callback: missing refresh token or scope is flagged, not reported as fully connected", async () => {
    tokenResponse = () => new Response(JSON.stringify({ access_token: "a", expires_in: 3600, scope: GSC }), { status: 200 });
    const noRefresh = await callback(A, stateFrom((await start(A, orgA, projA)).body.authUrl));
    expect(noRefresh.body.status).toBe("needs_reauth");
    tokenResponse = () => new Response(JSON.stringify({ access_token: "a", refresh_token: "r", expires_in: 3600, scope: GSC }), { status: 200 });
    const partial = await callback(A, stateFrom((await start(A, orgA, projA)).body.authUrl));
    expect(partial.body.status).toBe("partial");
    tokenResponse = () => new Response(JSON.stringify({ access_token: "ya29.ACCESS", refresh_token: "1//REFRESH", expires_in: 3600, scope: `${GSC} ${GA4}` }), { status: 200 });
  });

  it("list: shows status and properties but never token material; other orgs see nothing", async () => {
    const list = (await http.get(`/api/projects/${projA}/connectors`).set(as(A, orgA))).body as Record<string, unknown>[];
    const c = list.find((x) => x.id === connectorId)!;
    expect(c).toMatchObject({ provider: "google", status: "connected" });
    expect(Object.keys(c)).not.toContain("token_ciphertext");
    expect(JSON.stringify(list)).not.toContain("REFRESH");
    expect((await http.get(`/api/projects/${projA}/connectors`).set(as(B, orgB))).body).toEqual([]);
    expect((await http.get(`/api/projects/${projA}/connectors`).set(as(B, orgA))).status).toBe(403);
  });

  it("properties: select GSC and GA4, validate ids, and block other tenants", async () => {
    const ok = await http.post(`/api/connectors/${connectorId}/properties`).set(as(A, orgA)).send({ kind: "gsc", externalId: "sc-domain:site.test" });
    expect(ok.status).toBe(201);
    expect((await http.post(`/api/connectors/${connectorId}/properties`).set(as(A, orgA)).send({ kind: "ga4", externalId: "123456789" })).status).toBe(201);
    expect((await http.post(`/api/connectors/${connectorId}/properties`).set(as(A, orgA)).send({ kind: "ga4", externalId: "not-a-number" })).status).toBe(400);
    expect((await http.post(`/api/connectors/${connectorId}/properties`).set(as(A, orgA)).send({ kind: "gsc", externalId: "javascript:alert(1)" })).status).toBe(400);
    expect((await http.post(`/api/connectors/${connectorId}/properties`).set(as(B, orgB)).send({ kind: "gsc", externalId: "sc-domain:evil.test" })).status).toBe(404);
    const list = (await http.get(`/api/projects/${projA}/connectors`).set(as(A, orgA))).body.find((x: { id: string }) => x.id === connectorId);
    expect(list.properties.map((p: { kind: string }) => p.kind).sort()).toEqual(["ga4", "gsc"]);
  });

  it("db: a property cannot reference another org's connector (composite tenant FK)", async () => {
    await expect(withTenant(orgB, (db) => db.query(
      "INSERT INTO properties (org_id, project_id, kind, external_id, connector_id) VALUES ($1,$2,'gsc','sc-domain:x.test',$3)", [orgB, projB, connectorId]), pool)).rejects.toThrow(/foreign key/i);
  });

  it("collect: needs a selected property, enqueues once for the right org, and other tenants get 404", async () => {
    const fresh = (await callback(A, stateFrom((await start(A, orgA, projA)).body.authUrl))).body.id;
    const noProp = await http.post(`/api/connectors/${fresh}/collect`).set(as(A, orgA));
    expect(noProp.status).toBe(400);
    expect(collectJobs).toEqual([]);

    const res = await http.post(`/api/connectors/${connectorId}/collect`).set(as(A, orgA));
    expect(res.status).toBe(202);
    expect(collectJobs).toEqual([{ orgId: orgA, connectorId }]);
    expect((await http.post(`/api/connectors/${connectorId}/collect`).set(as(B, orgB))).status).toBe(404);
    expect((await http.post(`/api/connectors/${connectorId}/collect`).set(as(V, orgA))).status).toBe(403);
    expect(collectJobs).toHaveLength(1);

    collectQueue.fail = true;
    expect((await http.post(`/api/connectors/${connectorId}/collect`).set(as(A, orgA))).status).toBe(503);
    collectQueue.fail = false;
  });

  it("revoke: other tenants get 404 and nothing changes", async () => {
    expect((await http.delete(`/api/connectors/${connectorId}`).set(as(B, orgB))).status).toBe(404);
    expect((await http.delete(`/api/connectors/${connectorId}`).set(as(V, orgA))).status).toBe(403);
    const row = (await withTenant(orgA, (db) => db.query("SELECT status, token_ciphertext FROM connectors WHERE id = $1", [connectorId]), pool)).rows[0];
    expect(row.status).toBe("connected");
    expect(row.token_ciphertext).not.toBeNull();
  });

  it("revoke: calls Google, wipes the tokens and is idempotent", async () => {
    const before = calls.length;
    const res = await http.delete(`/api/connectors/${connectorId}`).set(as(A, orgA));
    expect(res.body).toEqual({ status: "revoked", remoteRevoked: true });
    const revoke = calls.slice(before).find((c) => c.url.endsWith("/revoke"))!;
    expect(revoke.body).toContain("token=1%2F%2FREFRESH");
    const row = (await withTenant(orgA, (db) => db.query("SELECT status, token_ciphertext, revoked_at FROM connectors WHERE id = $1", [connectorId]), pool)).rows[0];
    expect(row.status).toBe("revoked");
    expect(row.token_ciphertext).toBeNull();
    expect(row.revoked_at).not.toBeNull();
    expect((await http.delete(`/api/connectors/${connectorId}`).set(as(A, orgA))).body.status).toBe("revoked");
    expect((await http.post(`/api/connectors/${connectorId}/properties`).set(as(A, orgA)).send({ kind: "gsc", externalId: "sc-domain:other.test" })).status).toBe(400);
    expect((await http.post(`/api/connectors/${connectorId}/collect`).set(as(A, orgA))).status).toBe(400);   // revoked connectors cannot be collected
  });

  it("revoke: when Google does not confirm, local tokens are still deleted and the gap is recorded", async () => {
    const id = (await callback(A, stateFrom((await start(A, orgA, projA)).body.authUrl))).body.id;
    revokeOk = false;
    const res = await http.delete(`/api/connectors/${id}`).set(as(A, orgA));
    revokeOk = true;
    expect(res.body).toEqual({ status: "revoked", remoteRevoked: false });
    const row = (await withTenant(orgA, (db) => db.query("SELECT token_ciphertext, last_error FROM connectors WHERE id = $1", [id]), pool)).rows[0];
    expect(row.token_ciphertext).toBeNull();
    expect(row.last_error).toContain("not confirmed");
  });
});
