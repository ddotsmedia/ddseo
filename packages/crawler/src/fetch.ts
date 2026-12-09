import { Agent, request } from "undici";
import { createHash } from "node:crypto";
import { checkUrl, guardedLookup, BlockedDestinationError, type GuardOptions } from "./ssrf.js";

export interface FetchOptions {
  guard?: GuardOptions;
  timeoutMs?: number;      // whole request incl. body
  maxBytes?: number;       // body cap
  maxRedirects?: number;
  userAgent?: string;
  /** HEAD for cheap external link checks; default GET. */
  method?: "GET" | "HEAD";
}

export interface FetchResult {
  ok: boolean;
  status: number | null;
  finalUrl: string;
  redirectChain: string[];
  /** HTTP status of each redirect hop, parallel to redirectChain (301/302/307/308...). */
  redirectStatuses: number[];
  headers: Record<string, string>;
  body: string | null;
  bytes: number;
  sha256: string | null;
  error?: string;
  blocked?: boolean;
}

const agents = new Map<boolean, Agent>();
function agentFor(guard: GuardOptions): Agent {
  const key = !!guard.allowLoopbackForTesting;
  let a = agents.get(key);
  if (!a) {
    a = new Agent({ connect: { lookup: guardedLookup(guard), timeout: 10_000 }, headersTimeout: 15_000, bodyTimeout: 15_000, connections: 16 });
    agents.set(key, a);
  }
  return a;
}

/** Fetch with manual redirects: every hop is re-validated (URL rules + DNS check at connect). */
export async function guardedFetch(url: string, o: FetchOptions = {}): Promise<FetchResult> {
  const guard = o.guard ?? {};
  const maxBytes = o.maxBytes ?? 5 * 1024 * 1024;
  const maxRedirects = o.maxRedirects ?? 5;
  const signal = AbortSignal.timeout(o.timeoutMs ?? 15_000);
  const chain: string[] = [];
  const statuses: number[] = [];
  let current = url;
  const fail = (error: string, blocked = false): FetchResult =>
    ({ ok: false, status: null, finalUrl: current, redirectChain: chain, redirectStatuses: statuses, headers: {}, body: null, bytes: 0, sha256: null, error, blocked });

  try {
    for (let hop = 0; ; hop++) {
      checkUrl(current, guard);
      const res = await request(current, {
        method: o.method ?? "GET",
        dispatcher: agentFor(guard),
        signal,
        headers: { "user-agent": o.userAgent ?? "DDSEOBot/0.1 (+https://ddseoddseo.com/bot)", accept: "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.5" },
      });
      const headers: Record<string, string> = {};
      for (const [k, v] of Object.entries(res.headers)) if (v !== undefined) headers[k] = Array.isArray(v) ? v.join(", ") : String(v);

      if (res.statusCode >= 300 && res.statusCode < 400 && headers.location) {
        await res.body.dump();
        if (hop >= maxRedirects) return { ...fail("too many redirects"), status: res.statusCode, headers };
        current = new URL(headers.location, current).toString();
        chain.push(current);
        statuses.push(res.statusCode);
        continue;
      }

      const len = Number(headers["content-length"] ?? 0);
      if (len > maxBytes) { res.body.destroy(); return { ...fail(`body exceeds ${maxBytes} bytes`), status: res.statusCode, headers }; }
      const chunks: Buffer[] = [];
      let bytes = 0;
      for await (const chunk of res.body) {
        bytes += chunk.length;
        if (bytes > maxBytes) { res.body.destroy(); return { ...fail(`body exceeds ${maxBytes} bytes`), status: res.statusCode, headers }; }
        chunks.push(chunk as Buffer);
      }
      const buf = Buffer.concat(chunks);
      return {
        ok: true, status: res.statusCode, finalUrl: current, redirectChain: chain, redirectStatuses: statuses, headers,
        body: buf.toString("utf8"), bytes, sha256: createHash("sha256").update(buf).digest("hex"),
      };
    }
  } catch (e) {
    const err = e as Error & { cause?: unknown };
    const blocked = err instanceof BlockedDestinationError || err.cause instanceof BlockedDestinationError;
    return fail(blocked ? (err.cause instanceof Error ? err.cause.message : err.message) : err.name === "TimeoutError" ? "timeout" : err.message, blocked);
  }
}
