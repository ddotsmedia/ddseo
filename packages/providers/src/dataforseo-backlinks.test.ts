import { describe, it, expect } from "vitest";
import { backlinksProfile, normaliseDomain, normaliseLink } from "./dataforseo-backlinks.js";

const auth = { login: "l", password: "p" };
const task = (items: unknown[], cost = 0.01) => ({ status_code: 20000, tasks: [{ id: "t", status_code: 20000, cost, result: [{ items }] }] });
const seq = (...bodies: { body: unknown; status?: number }[]) => { let i = 0; const urls: string[] = []; const f = (async (u: string) => { urls.push(u); const b = bodies[i++]!; return new Response(JSON.stringify(b.body), { status: b.status ?? 200 }); }) as unknown as typeof fetch; return { f, urls }; };
const DOMS = [{ domain: "www.News.com", backlinks: 10, rank: 55, referring_links_attributes: { nofollow: 2, ugc: 1 }, first_seen: "2026-01-01", last_seen: "2026-11-01" }, { domain: "blog.test", backlinks: 3 }, { nofollow: 1 }];
const LINKS = [{ domain_from: "news.com", url_from: "https://news.com/a", anchor: "Acme", dofollow: true }, { domain_from: "blog.test", url_from: "https://blog.test/b", anchor: null, dofollow: false, attributes: ["ugc"] }, { url_from: "x" }];

describe("DataForSEO backlinks (fixtures)", () => {
  it("normalises domains and links; rank stays null when absent; rows without a domain are dropped", () => {
    expect(DOMS.map(normaliseDomain).filter(Boolean)).toEqual([
      { domain: "news.com", backlinks: 10, rank: 55, dofollow: 8, nofollow: 2, ugc: 1, sponsored: 0, firstSeen: "2026-01-01", lastSeen: "2026-11-01" },
      { domain: "blog.test", backlinks: 3, rank: null, dofollow: 3, nofollow: 0, ugc: 0, sponsored: 0, firstSeen: null, lastSeen: null }]);
    expect(LINKS.map(normaliseLink).filter(Boolean)).toEqual([{ domainFrom: "news.com", urlFrom: "https://news.com/a", anchor: "Acme", rel: [] }, { domainFrom: "blog.test", urlFrom: "https://blog.test/b", anchor: null, rel: ["nofollow", "ugc"] }]);
  });
  it("two calls, summed cost, estimated class with methodology; failures carry no data", async () => {
    const { f, urls } = seq({ body: task(DOMS, 0.02) }, { body: task(LINKS, 0.03) });
    const r = await backlinksProfile(auth, "acme.com", {}, f);
    expect(r).toMatchObject({ status: "ok", infoClass: "estimated", costUsd: 0.05, costUnits: 2 });
    expect(r.methodology).toMatch(/incomplete/);
    expect(r.data!.domains).toHaveLength(2); expect(r.data!.links).toHaveLength(2);
    expect(urls[0]).toContain("referring_domains/live"); expect(urls[1]).toContain("backlinks/live");
    expect((await backlinksProfile(auth, "a.com", {}, seq({ body: {}, status: 401 }).f)).status).toBe("refused");
    expect((await backlinksProfile(auth, "a.com", {}, seq({ body: task(DOMS) }, { body: {}, status: 500 }).f)).data).toBeNull();
    expect((await backlinksProfile(auth, "a.com", {}, seq({ body: task([]) }, { body: task([]) }).f)).status).toBe("no_data");
    expect((await backlinksProfile(auth, "a.com", {}, (async () => { throw new Error("net"); }) as unknown as typeof fetch)).status).toBe("failed");
  });
});
