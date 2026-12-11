import { HttpException, HttpStatus } from "@nestjs/common";
import { createHmac, timingSafeEqual } from "node:crypto";

/** Post-deploy smoke bypass: true only when SMOKE_TOKEN (>=16 chars) is set on the server and the request carries the same value in x-smoke-token (constant-time compare). */
export function isSmokeRequest(headers: Record<string, unknown> | { get(n: string): string | null }): boolean {
  const want = process.env.SMOKE_TOKEN; if (!want || want.length < 16) return false;
  const h = headers as { get?: (n: string) => string | null };
  const got = String(typeof h.get === "function" ? h.get("x-smoke-token") ?? "" : (headers as Record<string, unknown>)["x-smoke-token"] ?? "");
  const a = Buffer.from(got), b = Buffer.from(want);
  return a.length === b.length && timingSafeEqual(a, b);
}

/** Sliding-window per-key limiter (in-memory, single API instance). Keys are HMAC-hashed IPs so no raw IP is kept. Clock is injectable for tests. */
export class RateLimiter {
  private hits = new Map<string, number[]>();
  constructor(private readonly now: () => number = Date.now) {}
  /** Records a hit and returns whether it is allowed. Blocked hits are not recorded. */
  take(key: string, max: number, windowMs: number): { ok: boolean; retryAfterSec: number } {
    const t = this.now(), fresh = (this.hits.get(key) ?? []).filter((x) => t - x < windowMs);
    if (fresh.length >= max) { this.hits.set(key, fresh); return { ok: false, retryAfterSec: Math.max(1, Math.ceil((fresh[0]! + windowMs - t) / 1000)) }; }
    fresh.push(t); this.hits.set(key, fresh);
    if (this.hits.size > 50_000) for (const [k, v] of this.hits) if (!v.some((x) => t - x < windowMs)) this.hits.delete(k);
    return { ok: true, retryAfterSec: 0 };
  }
  reset() { this.hits.clear(); }
}

export const hashIp = (ip: string) => createHmac("sha256", process.env.LICENCE_PEPPER ?? process.env.TOKEN_ENC_KEY ?? "dev-rate-pepper").update(ip).digest("hex").slice(0, 24);

/** Client IP: only trust x-forwarded-for when behind our own proxy (TRUST_PROXY=1); otherwise the socket address. */
export function clientIp(req: { headers: Record<string, unknown>; ip?: string; socket?: { remoteAddress?: string } }): string {
  const xff = process.env.TRUST_PROXY === "1" ? String(req.headers["x-forwarded-for"] ?? "").split(",")[0]?.trim() : "";
  return xff || req.ip || req.socket?.remoteAddress || "unknown";
}

export function enforce(limiter: RateLimiter, bucket: string, ip: string, max: number, windowMs: number): void {
  const r = limiter.take(`${bucket}:${hashIp(ip)}`, max, windowMs);
  if (!r.ok) throw new HttpException({ statusCode: 429, code: "rate_limited", retryAfterSec: r.retryAfterSec, message: "Too many requests from your network. Please try again later." }, HttpStatus.TOO_MANY_REQUESTS);
}
