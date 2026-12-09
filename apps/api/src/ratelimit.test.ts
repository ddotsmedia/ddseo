import { describe, it, expect } from "vitest";
import { RateLimiter, enforce, hashIp, clientIp } from "./ratelimit.js";

describe("per-IP rate limiter", () => {
  it("allows N hits per window, blocks the next, and frees after the window", () => {
    let t = 0; const l = new RateLimiter(() => t);
    for (let i = 0; i < 3; i++) expect(l.take("a", 3, 1000).ok).toBe(true);
    const b = l.take("a", 3, 1000); expect(b.ok).toBe(false); expect(b.retryAfterSec).toBe(1);
    expect(l.take("b", 3, 1000).ok).toBe(true);        // other keys independent
    t = 1001; expect(l.take("a", 3, 1000).ok).toBe(true);
  });
  it("enforce throws 429 with code and hashes the IP", () => {
    const l = new RateLimiter(); enforce(l, "x", "1.2.3.4", 1, 1000);
    try { enforce(l, "x", "1.2.3.4", 1, 1000); throw new Error("no"); } catch (e) { expect((e as { getStatus(): number }).getStatus()).toBe(429); expect(JSON.stringify((e as { getResponse(): unknown }).getResponse())).toContain("rate_limited"); }
    expect(hashIp("1.2.3.4")).not.toContain("1.2.3.4");
  });
  it("x-forwarded-for is ignored unless TRUST_PROXY=1", () => {
    const req = { headers: { "x-forwarded-for": "9.9.9.9" }, ip: "1.1.1.1" };
    expect(clientIp(req)).toBe("1.1.1.1");
    process.env.TRUST_PROXY = "1"; expect(clientIp(req)).toBe("9.9.9.9"); delete process.env.TRUST_PROXY;
  });
});
