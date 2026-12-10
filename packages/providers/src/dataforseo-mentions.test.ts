import { describe, it, expect } from "vitest";
import { brandMentions, normaliseMention } from "./dataforseo-mentions.js";

const auth = { login: "l", password: "p" };
const resp = (body: unknown, status = 200) => (async () => new Response(JSON.stringify(body), { status })) as unknown as typeof fetch;
const ok = (items: unknown[]) => ({ status_code: 20000, tasks: [{ id: "t", status_code: 20000, cost: 0.02, result: [{ items }] }] });
describe("DataForSEO content analysis mentions (fixtures)", () => {
  it("takes the provider's top connotation; missing sentiment stays null; own domain and bad rows are dropped", async () => {
    expect(normaliseMention({ url: "https://www.blog.test/a", content_info: { title: "T", connotation_types: { positive: 0.1, negative: 0.7, neutral: 0.2 } } })).toEqual({ url: "https://www.blog.test/a", domain: "blog.test", title: "T", sentiment: "negative" });
    expect(normaliseMention({ url: "https://x.test/", content_info: {} })!.sentiment).toBeNull();
    expect(normaliseMention({ url: "not a url" })).toBeNull();
    const r = await brandMentions(auth, "Acme", "acme.com", {}, resp(ok([{ url: "https://news.test/a", content_info: { connotation_types: { positive: 1 } } }, { url: "https://acme.com/own" }, { nourl: 1 }])));
    expect(r).toMatchObject({ status: "ok", infoClass: "estimated", costUsd: 0.02 });
    expect(r.data!.map((m) => m.domain)).toEqual(["news.test"]);
    expect((await brandMentions(auth, "A", "a.com", {}, resp({}, 401))).status).toBe("refused");
    expect((await brandMentions(auth, "A", "a.com", {}, resp(ok([])))).status).toBe("no_data");
  });
});
