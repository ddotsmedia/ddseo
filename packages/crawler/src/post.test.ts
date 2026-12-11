import { describe, it, expect, afterAll, beforeAll } from "vitest";
import http from "node:http";
import type { AddressInfo } from "node:net";
import { guardedPost, extractDoc, arabicSignals } from "./index.js";

describe("guardedPost (outgoing webhooks)", () => {
  let srv: http.Server, base: string; const got: { body: string; sig?: string }[] = [];
  beforeAll(async () => {
    srv = http.createServer((req, res) => {
      if (req.url === "/redirect") { res.writeHead(302, { location: "http://127.0.0.1:1/internal" }); return res.end(); }
      let b = ""; req.on("data", (c) => (b += c)); req.on("end", () => { got.push({ body: b, sig: req.headers["x-sig"] as string | undefined }); res.writeHead(req.url === "/fail" ? 500 : 200); res.end("ok"); });
    });
    await new Promise<void>((r) => srv.listen(0, "127.0.0.1", r)); base = `http://127.0.0.1:${(srv.address() as AddressInfo).port}`;
  });
  afterAll(() => new Promise((r) => srv.close(r)));
  it("blocks private, loopback, metadata and non-https targets with the production guard", async () => {
    for (const u of ["https://127.0.0.1/x", "https://10.0.0.5/x", "https://192.168.1.1/x", "https://169.254.169.254/latest", "https://[::1]/x", "https://localhost/x", "https://metadata.google.internal/x", "https://example.com:8443/x", "http://example.com/x", "ftp://example.com/x", "https://u:p@example.com/x"]) {
      const r = await guardedPost(u, "{}");
      expect(r.ok, u).toBe(false); expect(r.status, u).toBeNull();
    }
  });
  it("blocks a hostname that resolves to a private address (DNS check at connect)", async () => {
    const r = await guardedPost("https://localtest.me/x", "{}", { timeoutMs: 3000 });   // public DNS name that resolves to 127.0.0.1
    expect(r.ok).toBe(false);
  });
  it("delivers to an allowed test target, reports failures, and never follows a redirect", async () => {
    const o = { guard: { allowLoopbackForTesting: true }, allowHttp: true, headers: { "x-sig": "abc" } };
    expect(await guardedPost(`${base}/hook`, '{"a":1}', o)).toMatchObject({ ok: true, status: 200 });
    expect(got.at(-1)).toEqual({ body: '{"a":1}', sig: "abc" });
    expect(await guardedPost(`${base}/fail`, "{}", o)).toMatchObject({ ok: false, status: 500 });
    const redir = await guardedPost(`${base}/redirect`, "{}", o);
    expect(redir).toMatchObject({ ok: false, status: 302, error: "redirect not followed" });
  });
});

describe("arabic signals and doc extraction", () => {
  it("derives language, direction, digits and font", () => {
    const s = arabicSignals({ htmlLang: "AR-AE", htmlDir: "rtl", bodyDir: null, text: "مرحبا بكم في متجرنا 123 ٤٥٦", fontCss: "@font-face{font-family:Cairo}" });
    expect(s).toMatchObject({ htmlLang: "ar-ae", htmlDir: "rtl", indicDigits: 3, westernDigits: 3, fontDeclared: true });
    expect(s.arabicShare).toBeGreaterThan(0.6);
    expect(arabicSignals({ htmlLang: null, htmlDir: null, bodyDir: null, text: "", fontCss: "" })).toMatchObject({ arabicShare: 0, fontDeclared: false });
  });
  it("extracts headings, opening paragraph and schema types", () => {
    const d = extractDoc('<html lang="en"><head><title>T</title><script type="application/ld+json">{"@type":"Article"}</script></head><body><main><h1>Main</h1><p>Opening answer here.</p><h2>Why?</h2><p>Because.</p><ol><li>a</li></ol></main></body></html>');
    expect(d).toMatchObject({ lang: "en", h1Count: 1, openingPara: "Opening answer here.", schemaTypes: ["Article"], hasOrderedList: true });
    expect(d.headings.map((h) => [h.level, h.text, h.firstParaWords])).toEqual([[1, "Main", 3], [2, "Why?", 1]]);
  });
});
