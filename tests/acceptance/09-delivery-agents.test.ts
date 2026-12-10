// The delivery agents live outside the app (customer side). This proves the Cloudflare Worker agent's hash rules match the server's and that it never overwrites a changed value.
import { describe, it, expect } from "vitest";
import { valueHash } from "@ddseo/shared";
// @ts-expect-error plain JavaScript module that runs on Cloudflare
import { applyChange, sha256Hex } from "../../integrations/cloudflare-worker/worker.js";

const page = (title: string, extra = "") => `<html><head><title>${title}</title>${extra}</head><body><h1>x</h1></body></html>`;
const change = (o: object) => ({ id: "c1", url: "https://x.test/p", ...o });

describe("Cloudflare Worker delivery agent", () => {
  it("hashes exactly like the server (whitespace-insensitive, absent = empty)", async () => {
    for (const s of ["Old title", "  A   B ", "", "عنوان"]) expect(await sha256Hex(s)).toBe(valueHash(s));
    expect(await sha256Hex(null)).toBe(valueHash(null));
  });
  it("applies a title only when the live title matches the expected hash; otherwise reports a conflict and changes nothing", async () => {
    const c = change({ op: "set", field: "title", value: "New <title> & more", expectCurrentHash: valueHash("Old title") });
    const ok = await applyChange(page("Old title"), c);
    expect(ok.result).toBe("applied"); expect(ok.html).toContain("<title>New &lt;title&gt; &amp; more</title>");
    const edited = page("Someone edited this");
    const bad = await applyChange(edited, c);
    expect(bad).toMatchObject({ result: "conflict", html: edited, currentValue: "Someone edited this" });
  });
  it("rollback restores only if the value is still the applied one", async () => {
    const r = change({ op: "restore", field: "title", value: "Old title", expectCurrentHash: valueHash("New title") });
    expect((await applyChange(page("New title"), r)).html).toContain("<title>Old title</title>");
    const later = page("A later edit");
    expect(await applyChange(later, r)).toMatchObject({ result: "rollback_conflict", html: later });
  });
  it("meta description is added when absent (expected hash of nothing) and replaced when present", async () => {
    const add = await applyChange(page("T"), change({ op: "set", field: "meta_description", value: "Desc", expectCurrentHash: valueHash(null) }));
    expect(add.result).toBe("applied"); expect(add.html).toContain('<meta name="description" content="Desc">');
    const rep = await applyChange(page("T", '<meta name="description" content="Old">'), change({ op: "set", field: "meta_description", value: "New", expectCurrentHash: valueHash("Old") }));
    expect(rep.html).toContain('content="New"'); expect(rep.html).not.toContain("Old");
  });
  it("JSON-LD and internal links are injected once with a marker and removed cleanly on rollback", async () => {
    const ld = change({ op: "set", field: "jsonld", value: '{"@context":"https://schema.org","@type":"Organization"}', expectCurrentHash: valueHash(null) });
    const a = await applyChange(page("T"), ld);
    expect(a.result).toBe("applied"); expect(a.html).toContain('data-ddseo="c1"');
    expect((await applyChange(a.html, ld)).result).toBe("skipped");                               // idempotent
    const back = await applyChange(a.html, change({ op: "restore", field: "jsonld", value: null, expectCurrentHash: "" }));
    expect(back.result).toBe("rolled_back"); expect(back.html).not.toContain("data-ddseo");
    const link = await applyChange(page("T"), change({ op: "set", field: "internal_link", value: JSON.stringify({ href: "/related?a=1", anchor: 'Related <b>' }), expectCurrentHash: valueHash(null) }));
    expect(link.html).toContain('<a href="/related?a=1">Related &lt;b&gt;</a>');
  });
});
