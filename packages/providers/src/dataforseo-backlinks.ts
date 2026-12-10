import type { ProviderResult } from "./index.js";

const OK = 20000;
export const BACKLINKS_ENDPOINT = "backlinks";
export const BACKLINKS_EST_USD = 0.05;
export interface BacklinkDomain { domain: string; backlinks: number; rank: number | null; dofollow: number; nofollow: number; ugc: number; sponsored: number; firstSeen: string | null; lastSeen: string | null }
export interface BacklinkRow { domainFrom: string; urlFrom: string; anchor: string | null; rel: string[] }
export interface BacklinkProfile { domains: BacklinkDomain[]; links: BacklinkRow[] }
type Auth = { login: string; password: string };

const hdr = (a: Auth) => ({ authorization: `Basic ${Buffer.from(`${a.login}:${a.password}`).toString("base64")}`, "content-type": "application/json" });
const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : 0);
const bare = (d: string) => d.toLowerCase().replace(/^www\./, "");

/** Pure: DataForSEO referring_domains item -> our row. Counts the provider did not send are 0 here only for the per-rel breakdown; `rank` stays null when absent. */
export function normaliseDomain(i: Record<string, any>): BacklinkDomain | null {
  const domain = typeof i.domain === "string" ? bare(i.domain) : null;
  if (!domain) return null;
  const attrs = (i.referring_links_attributes ?? {}) as Record<string, number>;
  const backlinks = num(i.backlinks);
  const nofollow = num(attrs.nofollow), ugc = num(attrs.ugc), sponsored = num(attrs.sponsored);
  return { domain, backlinks, rank: typeof i.rank === "number" ? i.rank : null, dofollow: Math.max(0, backlinks - nofollow), nofollow, ugc, sponsored, firstSeen: i.first_seen ?? null, lastSeen: i.last_seen ?? null };
}
export function normaliseLink(i: Record<string, any>): BacklinkRow | null {
  const from = typeof i.domain_from === "string" ? bare(i.domain_from) : null;
  if (!from || typeof i.url_from !== "string") return null;
  const rel = ([] as string[]).concat(i.dofollow === false ? ["nofollow"] : [], Array.isArray(i.attributes) ? i.attributes.map(String) : []);
  return { domainFrom: from, urlFrom: i.url_from, anchor: typeof i.anchor === "string" ? i.anchor : null, rel: [...new Set(rel)] };
}

async function call(a: Auth, path: string, body: unknown, f: typeof fetch) {
  const res = await f(`https://api.dataforseo.com/v3/backlinks/${path}`, { method: "POST", headers: hdr(a), body: JSON.stringify([body]) });
  if (res.status === 401 || res.status === 403) return { status: "refused" as const };
  if (!res.ok) return { status: "failed" as const };
  const b = (await res.json()) as { status_code: number; tasks?: { id?: string; status_code: number; cost?: number; result?: { items?: Record<string, any>[] }[] | null }[] };
  const t = b.tasks?.[0];
  if (b.status_code !== OK || !t || t.status_code !== OK) return { status: "failed" as const };
  return { status: "ok" as const, items: (t.result ?? []).flatMap((r) => r.items ?? []), cost: t.cost ?? 0, id: t.id ?? null };
}

/**
 * Referring domains and a sample of individual links for one domain (two provider calls). A provider estimate: its index is incomplete.
 * Shapes follow the documented format and are tested on fixtures only (docs/BLOCKERS.md).
 */
export async function backlinksProfile(auth: Auth, domain: string, o: { domainLimit?: number; linkLimit?: number } = {}, fetchFn: typeof fetch = fetch): Promise<ProviderResult<BacklinkProfile>> {
  const mk = (data: BacklinkProfile | null, status: ProviderResult<BacklinkProfile>["status"], cost = 0, ref: string | null = null): ProviderResult<BacklinkProfile> => ({
    data, status, infoClass: "estimated", source: "dataforseo", endpoint: BACKLINKS_ENDPOINT, method: "provider_labs",
    methodology: "DataForSEO Backlinks index: referring domains and links found by the provider's crawler. The index is incomplete and counts differ between providers.", observedAt: new Date(), costUnits: 2, costUsd: cost, chargeRef: ref,
  });
  try {
    const d = await call(auth, "referring_domains/live", { target: domain, limit: o.domainLimit ?? 500, order_by: ["rank,desc"], exclude_internal_backlinks: true }, fetchFn);
    if (d.status !== "ok") return mk(null, d.status);
    const l = await call(auth, "backlinks/live", { target: domain, limit: o.linkLimit ?? 500, mode: "as_is", order_by: ["rank,desc"], exclude_internal_backlinks: true }, fetchFn);
    if (l.status !== "ok") return mk(null, l.status, d.cost, d.id);
    const domains = d.items.map(normaliseDomain).filter((x): x is BacklinkDomain => !!x);
    const links = l.items.map(normaliseLink).filter((x): x is BacklinkRow => !!x);
    return domains.length ? mk({ domains, links }, "ok", d.cost + l.cost, d.id) : mk(null, "no_data", d.cost + l.cost, d.id);
  } catch { return mk(null, "failed"); }
}
