import { describe, it, expect } from "vitest";
import { checkHttpToHttps, tlsDaysLeft } from "./site-probes.js";

describe("site probes", () => {
  it("http to https: true for a 301 to https, false for a plain 200, null when unreachable", async () => {
    expect(await checkHttpToHttps("https://x.ae", async () => ({ status: 301, location: "https://x.ae/" }))).toBe(true);
    expect(await checkHttpToHttps("https://x.ae", async () => ({ status: 200 }))).toBe(false);
    expect(await checkHttpToHttps("https://x.ae", async () => ({ status: 302, location: "http://x.ae/" }))).toBe(false);
    expect(await checkHttpToHttps("https://x.ae", async () => { throw new Error("refused"); })).toBeNull();
  });

  it("probes the http:// version of the origin", async () => {
    let seen = "";
    await checkHttpToHttps("https://x.ae/", async (u) => { seen = u; return { status: 301, location: "https://x.ae/" }; });
    expect(seen).toBe("http://x.ae/");
  });

  it("tlsDaysLeft counts whole days", () => {
    expect(tlsDaysLeft(new Date("2027-01-08T00:00:00Z"), new Date("2026-12-09T12:00:00Z"))).toBe(29);
  });
});
