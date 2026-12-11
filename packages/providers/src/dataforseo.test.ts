import { describe, it, expect } from "vitest";
import { DataForSeoSerp } from "./dataforseo.js";

const q = { keyword: "seo dubai", locationCode: 2784, languageCode: "en", device: "desktop" as const, depth: 10 };
const json = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status });
const okTask = { id: "t1", status_code: 20000, cost: 0.002, result: [{ items: [{ type: "organic", rank_absolute: 1, url: "https://a.test/", domain: "a.test", title: "A" }, { type: "paid", url: "https://x" }] }] };

describe("DataForSeoSerp", () => {
  const mk = (fn: (url: string, init?: RequestInit) => Response) => new DataForSeoSerp({ login: "l", password: "p" }, (async (u: string, i?: RequestInit) => fn(u, i)) as unknown as typeof fetch);

  it("live: returns ranked organic items with cost and task id; sends Basic auth", async () => {
    let auth = "";
    const r = await mk((_u, i) => { auth = (i!.headers as Record<string, string>).authorization!; return json({ status_code: 20000, tasks: [okTask] }); }).fetch(q, "live");
    expect(r).toMatchObject({ status: "ok", infoClass: "observed", source: "dataforseo", endpoint: "serp_live", costUsd: 0.002, chargeRef: "t1" });
    expect(r.data).toEqual([{ rank: 1, url: "https://a.test/", domain: "a.test", type: "organic", title: "A" }]);
    expect(auth).toBe(`Basic ${Buffer.from("l:p").toString("base64")}`);
  });
  it("401 is refused, 5xx/network failed, empty is no_data — never an empty ok list", async () => {
    expect((await mk(() => json({}, 401)).fetch(q, "live")).status).toBe("refused");
    expect((await mk(() => json({}, 500)).fetch(q, "live")).status).toBe("failed");
    expect((await new DataForSeoSerp({ login: "l", password: "p" }, (async () => { throw new Error("x"); }) as unknown as typeof fetch).fetch(q, "live")).status).toBe("failed");
    const empty = await mk(() => json({ status_code: 20000, tasks: [{ id: "t", status_code: 20000, cost: 0.002, result: [{ items: [] }] }] })).fetch(q, "live");
    expect(empty).toMatchObject({ status: "no_data", data: null });
  });
  it("standard: posts a task then reads it once ready", async () => {
    let gets = 0;
    const r = await mk((u) => {
      if (u.endsWith("task_post")) return json({ status_code: 20000, tasks: [{ id: "t9", status_code: 20100, cost: 0.0006 }] });
      gets++;
      return gets < 2 ? json({ status_code: 20000, tasks: [{ id: "t9", status_code: 40602 }] }) : json({ status_code: 20000, tasks: [{ ...okTask, id: "t9", cost: 0.0006 }] });
    }).fetch(q, "standard");
    expect(r).toMatchObject({ status: "ok", endpoint: "serp_standard", chargeRef: "t9", costUsd: 0.0006 });
    expect(gets).toBe(2);
  });
  it("estimates cost from the published rates", () => {
    expect(new DataForSeoSerp({ login: "l", password: "p" }).estimateUsd([q, q], "standard")).toBeCloseTo(0.0012);
  });

  it("engines: path per engine, local SERP sends location_name, YouTube is live-only with channel", async () => {
    const urls: string[] = []; let body = "";
    const yt = { id: "y1", status_code: 20000, cost: 0.002, result: [{ items: [{ type: "youtube_video", rank_absolute: 2, url: "https://www.youtube.com/watch?v=1", title: "V", channel_name: "My Channel" }] }] };
    const r = await mk((u, i) => { urls.push(u); body = String(i?.body); return json({ status_code: 20000, tasks: [yt] }); }).fetch({ ...q, engine: "youtube", locationName: "Dubai,United Arab Emirates" }, "standard");
    expect(urls).toEqual(["https://api.dataforseo.com/v3/serp/youtube/organic/live/advanced"]);   // standard queue is not used for YouTube
    expect(JSON.parse(body)[0]).toMatchObject({ location_name: "Dubai,United Arab Emirates" });
    expect(JSON.parse(body)[0].location_code).toBeUndefined();
    expect(r).toMatchObject({ status: "ok", endpoint: "serp_youtube" });
    expect(r.data).toEqual([{ rank: 2, url: "https://www.youtube.com/watch?v=1", domain: "youtube.com", type: "organic", title: "V", channel: "My Channel" }]);
    expect(r.methodology).toContain("Youtube video SERP");
    const b = await mk((u) => { urls.push(u); return json({ status_code: 20000, tasks: [okTask] }); }).fetch({ ...q, engine: "bing" }, "live");
    expect(urls.at(-1)).toBe("https://api.dataforseo.com/v3/serp/bing/organic/live/advanced");
    expect(b.endpoint).toBe("serp_bing");
  });
});
