import { Agent, request } from "undici";
import { checkUrl, guardedLookup, BlockedDestinationError, type GuardOptions } from "./ssrf.js";

export interface PostResult { ok: boolean; status: number | null; error?: string; blocked?: boolean }
const agents = new Map<boolean, Agent>();
const agentFor = (g: GuardOptions) => {
  const k = !!g.allowLoopbackForTesting;
  let a = agents.get(k);
  if (!a) { a = new Agent({ connect: { lookup: guardedLookup(g), timeout: 8_000 }, headersTimeout: 10_000, bodyTimeout: 10_000, connections: 8 }); agents.set(k, a); }
  return a;
};

/**
 * Outgoing webhook delivery. Same SSRF rules as the crawler (ssrf.ts is reused as is): public unicast addresses only, ports 80/443, checked again at connect time
 * (DNS rebinding). Redirects are never followed: a 3xx answer is a failure, so a hook cannot bounce a request to an internal address.
 * Only https is allowed unless the caller passes allowHttp (tests).
 */
export async function guardedPost(url: string, body: string, o: { headers?: Record<string, string>; timeoutMs?: number; guard?: GuardOptions; allowHttp?: boolean } = {}): Promise<PostResult> {
  try {
    const u = checkUrl(url, o.guard ?? {});
    if (u.protocol !== "https:" && !o.allowHttp) throw new BlockedDestinationError(url, "https only");
    const res = await request(u.toString(), { method: "POST", dispatcher: agentFor(o.guard ?? {}), signal: AbortSignal.timeout(o.timeoutMs ?? 10_000), headers: { "content-type": "application/json", "user-agent": "DDSEO-Webhook/1.0 (+https://ddotsseo.com)", ...o.headers }, body });
    await res.body.dump();
    const ok = res.statusCode >= 200 && res.statusCode < 300;
    return { ok, status: res.statusCode, error: ok ? undefined : res.statusCode >= 300 && res.statusCode < 400 ? "redirect not followed" : `HTTP ${res.statusCode}` };
  } catch (e) {
    const blocked = e instanceof BlockedDestinationError || (e as { cause?: unknown }).cause instanceof BlockedDestinationError || /blocked destination/.test((e as Error).message);
    return { ok: false, status: null, error: blocked ? "blocked destination" : (e as Error).message.slice(0, 200), blocked };
  }
}
