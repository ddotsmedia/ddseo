import { describe, it, expect } from "vitest";
import { aiKeywordVolume } from "./dataforseo-ai-volume.js";

const auth = { login: "l", password: "p" };
const resp = (body: unknown, status = 200) => (async () => new Response(JSON.stringify(body), { status })) as unknown as typeof fetch;
const ok = (items: unknown[], cost = 0.02) => ({ status_code: 20000, tasks: [{ id: "t1", status_code: 20000, cost, result: [{ items }] }] });

describe("DataForSEO AI keyword volume (fixtures)", () => {
  it("returns estimated volumes; a keyword without a volume is null, never 0", async () => {
    const r = await aiKeywordVolume(auth, ["best crm", "crm for bakeries"], { locationCode: 2784, languageName: "English" }, resp(ok([{ keyword: "Best CRM", ai_search_volume: 1200 }, { keyword: "crm for bakeries", ai_search_volume: null }])));
    expect(r).toMatchObject({ status: "ok", infoClass: "estimated", source: "dataforseo", costUsd: 0.02, chargeRef: "t1" });
    expect(r.methodology).toMatch(/estimated/);
    expect(r.data).toEqual([{ keyword: "best crm", aiSearchVolume: 1200 }, { keyword: "crm for bakeries", aiSearchVolume: null }]);
  });
  it("maps failures to statuses without values", async () => {
    const o = { locationCode: 2784, languageName: "English" };
    expect((await aiKeywordVolume(auth, ["a"], o, resp({}, 401))).status).toBe("refused");
    expect((await aiKeywordVolume(auth, ["a"], o, resp({}, 500))).status).toBe("failed");
    expect((await aiKeywordVolume(auth, ["a"], o, resp({ status_code: 40000, tasks: [] }))).status).toBe("failed");
    expect((await aiKeywordVolume(auth, ["a"], o, resp(ok([])))).status).toBe("no_data");
    expect((await aiKeywordVolume(auth, [], o, resp(ok([])))).status).toBe("no_data");
    expect((await aiKeywordVolume(auth, ["a"], o, (async () => { throw new Error("net"); }) as unknown as typeof fetch)).data).toBeNull();
  });
});
