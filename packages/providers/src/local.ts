import type { ProviderResult } from "./index.js";
import type { FetchFn } from "./google.js";

const OK = 20000;
type Auth = { login: string; password: string };
const hdr = (a: Auth) => ({ authorization: `Basic ${Buffer.from(`${a.login}:${a.password}`).toString("base64")}`, "content-type": "application/json" });
const bareHost = (u: string | null | undefined) => { try { return u ? new URL(/^https?:/i.test(u) ? u : `https://${u}`).hostname.replace(/^www\./, "").toLowerCase() : null; } catch { return null; } };
const norm = (s: string | null | undefined) => (s ?? "").toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();

// ---------- DataForSEO: review ratings (Google listing, Trustpilot) ----------
export interface ReviewSummary { platform: "google" | "trustpilot"; title: string | null; rating: number | null; count: number | null }
export const REVIEWS_ENDPOINT = "reviews";
export const REVIEWS_EST_USD = 0.02;
export function normaliseReviewItem(platform: ReviewSummary["platform"], i: Record<string, any> | undefined): ReviewSummary | null {
  if (!i) return null;
  const r = i.rating ?? {};
  const rating = typeof r.value === "number" ? r.value : null, count = typeof r.votes_count === "number" ? r.votes_count : typeof i.reviews_count === "number" ? i.reviews_count : null;
  if (rating === null && count === null) return null;
  return { platform, title: typeof i.title === "string" ? i.title : null, rating, count };
}
/** Rating and review count from the provider's snapshot of a public listing. A listing with no rating is no_data (never 0 stars). */
export async function reviewSummary(auth: Auth, platform: ReviewSummary["platform"], q: { keyword: string; locationCode?: number; languageCode?: string }, fetchFn: typeof fetch = fetch): Promise<ProviderResult<ReviewSummary>> {
  const mk = (data: ReviewSummary | null, status: ProviderResult<ReviewSummary>["status"], cost = 0, ref: string | null = null): ProviderResult<ReviewSummary> => ({
    data, status, infoClass: "estimated", source: "dataforseo", endpoint: REVIEWS_ENDPOINT, method: "provider_labs",
    methodology: "DataForSEO snapshot of the public listing's rating and review count. Not read from the business's own account.", observedAt: new Date(), costUnits: 1, costUsd: cost, chargeRef: ref });
  const path = platform === "google" ? "business_data/google/my_business_info/live" : "business_data/trustpilot/search/live";
  const body = platform === "google" ? [{ keyword: q.keyword, location_code: q.locationCode ?? 2784, language_code: q.languageCode ?? "en" }] : [{ keyword: q.keyword, depth: 1 }];
  try {
    const res = await fetchFn(`https://api.dataforseo.com/v3/${path}`, { method: "POST", headers: hdr(auth), body: JSON.stringify(body) });
    if (res.status === 401 || res.status === 403) return mk(null, "refused");
    if (!res.ok) return mk(null, "failed");
    const b = (await res.json()) as { status_code: number; tasks?: { id?: string; status_code: number; cost?: number; result?: { items?: Record<string, any>[] }[] | null }[] };
    const t = b.tasks?.[0];
    if (b.status_code !== OK || !t || t.status_code !== OK) return mk(null, "failed", 0, t?.id ?? null);
    const item = (t.result ?? []).flatMap((r) => r.items ?? [])[0];
    const s = normaliseReviewItem(platform, item);
    return s ? mk(s, "ok", t.cost ?? 0, t.id ?? null) : mk(null, "no_data", t.cost ?? 0, t.id ?? null);
  } catch { return mk(null, "failed"); }
}

// ---------- DataForSEO: Google Maps rank at one point ----------
export interface MapsMatch { name: string; domain?: string | null; placeId?: string | null }
export interface MapsRank { rank: number | null; resultsSeen: number }
export const MAPS_ENDPOINT = "maps_serp";
export const MAPS_EST_USD_PER_POINT = 0.004;
/** Pure: where the business is in a Maps result list. place id wins, then website host, then exact normalised name. null = not in the results we got. */
export function ownMapsRank(items: Record<string, any>[], m: MapsMatch): MapsRank {
  const list = items.filter((i) => i.type === "maps_search" || i.type === "maps_paid_item" ? i.type === "maps_search" : false);
  const host = bareHost(m.domain);
  const hit = list.find((i) => (m.placeId && i.place_id === m.placeId) || (host && bareHost(i.domain ?? i.url) === host) || norm(i.title) === norm(m.name));
  return { rank: hit ? (typeof hit.rank_group === "number" ? hit.rank_group : typeof hit.rank_absolute === "number" ? hit.rank_absolute : null) : null, resultsSeen: list.length };
}
export async function mapsRank(auth: Auth, q: { keyword: string; lat: number; lng: number; zoom?: number; languageCode?: string; depth?: number }, match: MapsMatch, fetchFn: typeof fetch = fetch): Promise<ProviderResult<MapsRank>> {
  const mk = (data: MapsRank | null, status: ProviderResult<MapsRank>["status"], cost = 0, ref: string | null = null): ProviderResult<MapsRank> => ({
    data, status, infoClass: "observed", source: "dataforseo", endpoint: MAPS_ENDPOINT, method: "provider_serp",
    methodology: "Google Maps results for the keyword as seen from the stated coordinates, collected by DataForSEO.", observedAt: new Date(), costUnits: 1, costUsd: cost, chargeRef: ref });
  try {
    const res = await fetchFn("https://api.dataforseo.com/v3/serp/google/maps/live/advanced", { method: "POST", headers: hdr(auth),
      body: JSON.stringify([{ keyword: q.keyword, location_coordinate: `${q.lat},${q.lng},${q.zoom ?? 15}z`, language_code: q.languageCode ?? "en", depth: q.depth ?? 20 }]) });
    if (res.status === 401 || res.status === 403) return mk(null, "refused");
    if (!res.ok) return mk(null, "failed");
    const b = (await res.json()) as { status_code: number; tasks?: { id?: string; status_code: number; cost?: number; result?: { items?: Record<string, any>[] }[] | null }[] };
    const t = b.tasks?.[0];
    if (b.status_code !== OK || !t || t.status_code !== OK) return mk(null, "failed", 0, t?.id ?? null);
    const items = (t.result ?? []).flatMap((r) => r.items ?? []);
    const r = ownMapsRank(items, match);
    return r.resultsSeen === 0 ? mk(null, "no_data", t.cost ?? 0, t.id ?? null) : mk(r, "ok", t.cost ?? 0, t.id ?? null);
  } catch { return mk(null, "failed"); }
}

// ---------- Google Business Profile (customer OAuth) ----------
export class GbpError extends Error { constructor(public readonly reason: "unauthorized" | "forbidden" | "not_found" | "unavailable", m: string) { super(m); this.name = "GbpError"; } }
export interface GbpListing { locationId: string; name: string | null; phone: string | null; address: string | null; website: string | null; categories: string[]; hours: string | null }
export function normaliseGbpLocation(l: Record<string, any>): GbpListing {
  const a = l.storefrontAddress ?? {};
  const periods = (l.regularHours?.periods ?? []) as { openDay?: string; openTime?: { hours?: number }; closeTime?: { hours?: number } }[];
  const pad = (n?: number) => String(n ?? 0).padStart(2, "0");
  return { locationId: String(l.name ?? "").split("/").pop() ?? "", name: l.title ?? null, phone: l.phoneNumbers?.primaryPhone ?? null,
    address: [...(a.addressLines ?? []), a.locality, a.administrativeArea].filter(Boolean).join(", ") || null, website: l.websiteUri ?? null,
    categories: [l.categories?.primaryCategory?.displayName, ...(l.categories?.additionalCategories ?? []).map((c: any) => c.displayName)].filter(Boolean),
    hours: periods.length ? periods.map((p) => `${p.openDay} ${pad(p.openTime?.hours)}-${pad(p.closeTime?.hours)}`).join("; ") : null };
}
async function gbpGet(url: string, token: string, f: FetchFn) {
  let res: Response;
  try { res = await f(url, { headers: { authorization: `Bearer ${token}` } }); } catch { throw new GbpError("unavailable", "Google could not be reached"); }
  if (res.status === 401) throw new GbpError("unauthorized", "token rejected");
  if (res.status === 403) throw new GbpError("forbidden", "no access: the Business Profile API needs Google's approval for your project, and this account must manage the listing");
  if (res.status === 404) throw new GbpError("not_found", "account or location not found");
  if (!res.ok) throw new GbpError("unavailable", "Google returned an error");
  return res.json() as Promise<Record<string, any>>;
}
export async function gbpLocations(token: string, accountId: string, f: FetchFn = fetch): Promise<GbpListing[]> {
  if (!/^\d{4,25}$/.test(accountId)) throw new GbpError("not_found", "invalid account id");
  const b = await gbpGet(`https://mybusinessbusinessinformation.googleapis.com/v1/accounts/${accountId}/locations?readMask=name,title,phoneNumbers,categories,storefrontAddress,websiteUri,regularHours&pageSize=100`, token, f);
  return ((b.locations ?? []) as Record<string, any>[]).map(normaliseGbpLocation);
}
export async function gbpReviewSummary(token: string, accountId: string, locationId: string, f: FetchFn = fetch): Promise<{ rating: number | null; count: number | null }> {
  if (!/^\d{4,25}$/.test(accountId) || !/^\d{4,25}$/.test(locationId)) throw new GbpError("not_found", "invalid id");
  const b = await gbpGet(`https://mybusiness.googleapis.com/v4/accounts/${accountId}/locations/${locationId}/reviews?pageSize=1`, token, f);
  return { rating: typeof b.averageRating === "number" ? b.averageRating : null, count: typeof b.totalReviewCount === "number" ? b.totalReviewCount : null };
}
