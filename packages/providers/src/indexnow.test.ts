import { describe, it, expect } from "vitest";
import { pingIndexNow } from "./indexnow.js";
import { bingTrafficStats } from "./bing.js";

const res = (status: number, body?: unknown) => new Response(body === undefined ? null : JSON.stringify(body), { status });

describe("IndexNow", () => {
  const key = "abcd1234efgh5678";
  it("submits only URLs of the verified host and dedupes", async () => {
    let sent: { urlList: string[]; host: string } | undefined;
    const f = (async (_u: string, init: RequestInit) => { sent = JSON.parse(String(init.body)); return res(200); }) as unknown as typeof fetch;
    const r = await pingIndexNow(f, { host: "a.test", key, urls: ["https://a.test/x", "https://a.test/x", "https://evil.test/y", "not a url"] });
    expect(r).toEqual({ status: "ok", httpStatus: 200, submitted: 1 });
    expect(sent?.urlList).toEqual(["https://a.test/x"]);
  });
  it("refuses bad keys and empty lists without calling out", async () => {
    const f = (async () => { throw new Error("must not be called"); }) as unknown as typeof fetch;
    expect((await pingIndexNow(f, { host: "a.test", key: "short", urls: ["https://a.test/"] })).status).toBe("refused");
    expect((await pingIndexNow(f, { host: "a.test", key, urls: ["https://b.test/"] })).status).toBe("refused");
  });
  it("a non-2xx or network error is failed with nothing submitted", async () => {
    expect(await pingIndexNow((async () => res(429)) as unknown as typeof fetch, { host: "a.test", key, urls: ["https://a.test/"] })).toEqual({ status: "failed", httpStatus: 429, submitted: 0 });
    expect((await pingIndexNow((async () => { throw new Error("down"); }) as unknown as typeof fetch, { host: "a.test", key, urls: ["https://a.test/"] })).status).toBe("failed");
  });
});

describe("Bing traffic stats", () => {
  it("parses /Date()/ rows; empty is no_data, 403 refused, error failed (never zero)", async () => {
    const ok = await bingTrafficStats((async () => res(200, { d: [{ Date: "/Date(1733702400000)/", Clicks: 3, Impressions: 40 }] })) as unknown as typeof fetch, "k", "https://a.test/");
    expect(ok).toEqual({ status: "ok", days: [{ date: "2024-12-09", clicks: 3, impressions: 40 }] });
    expect((await bingTrafficStats((async () => res(200, { d: [] })) as unknown as typeof fetch, "k", "https://a.test/")).days).toBeNull();
    expect((await bingTrafficStats((async () => res(403)) as unknown as typeof fetch, "k", "https://a.test/")).status).toBe("refused");
    expect((await bingTrafficStats((async () => res(500)) as unknown as typeof fetch, "k", "https://a.test/")).status).toBe("failed");
    expect((await bingTrafficStats((async () => res(200)) as unknown as typeof fetch, "", "https://a.test/")).status).toBe("refused");
  });
});
