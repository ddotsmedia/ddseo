/** Local SEO: reproducible ranking grids, listing consistency against confirmed brand facts, and listing change detection. Pure functions over stored data. */
export const LOCAL_VERSION = "local-v1";
export interface GridPoint { id: string; row: number; col: number; lat: number; lng: number }
const R = 6371;
const round5 = (n: number) => Math.round(n * 1e5) / 1e5;

/** n x n grid (n odd, 3..9) centred on a point, `spacingKm` apart. Same inputs always give the same points, so a run can be repeated and compared. */
export function buildGrid(center: { lat: number; lng: number }, size: number, spacingKm: number): GridPoint[] {
  if (!Number.isInteger(size) || size < 3 || size > 9 || size % 2 === 0) throw new Error("grid size must be an odd number from 3 to 9");
  if (!(spacingKm >= 0.2 && spacingKm <= 50)) throw new Error("spacing must be between 0.2 and 50 km");
  if (!(Math.abs(center.lat) <= 85 && Math.abs(center.lng) <= 180)) throw new Error("invalid coordinates");
  const half = (size - 1) / 2, dLat = (spacingKm / R) * (180 / Math.PI), pts: GridPoint[] = [];
  for (let r = -half; r <= half; r++) for (let c = -half; c <= half; c++) {
    const lat = center.lat - r * dLat, dLng = (spacingKm / (R * Math.cos((lat * Math.PI) / 180))) * (180 / Math.PI);
    pts.push({ id: `r${r + half}c${c + half}`, row: r + half, col: c + half, lat: round5(lat), lng: round5(center.lng + c * dLng) });
  }
  return pts;
}

export interface GridResult { id: string; rank: number | null; status: "ok" | "failed" | "unavailable" }
/** rank null with status ok = the business was not in the results at that point (a real finding). failed/unavailable points are unknown and excluded, never counted as "not found". */
export function gridSummary(points: GridResult[]) {
  const ok = points.filter((p) => p.status === "ok");
  if (!ok.length) return { points: points.length, measured: 0, top3Share: null, top10Share: null, notFoundShare: null, avgRank: null };
  const ranked = ok.filter((p) => p.rank !== null) as { rank: number }[];
  return { points: points.length, measured: ok.length, top3Share: ok.filter((p) => p.rank !== null && p.rank <= 3).length / ok.length, top10Share: ok.filter((p) => p.rank !== null && p.rank <= 10).length / ok.length,
    notFoundShare: ok.filter((p) => p.rank === null).length / ok.length, avgRank: ranked.length ? Math.round((ranked.reduce((a, p) => a + p.rank, 0) / ranked.length) * 10) / 10 : null };
}

export interface Listing { name: string | null; phone: string | null; address: string | null; website: string | null; categories: string[]; hours: string | null }
const digits = (s: string | null) => (s ?? "").replace(/\D/g, "");
const host = (u: string | null) => { try { return new URL(/^https?:/i.test(u ?? "") ? u! : `https://${u}`).hostname.replace(/^www\./, "").toLowerCase(); } catch { return null; } };
const norm = (s: string | null) => (s ?? "").toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();

/** Name, phone, address and website of the listing versus your confirmed brand facts. Only facts you have confirmed are compared. */
export function napConsistency(facts: { name: string; phone?: string; url?: string; locations?: string[] }, l: Listing) {
  const checks: { field: string; ok: boolean; listing: string | null; fact: string }[] = [];
  checks.push({ field: "name", ok: norm(l.name) === norm(facts.name), listing: l.name, fact: facts.name });
  if (facts.phone && digits(facts.phone).length >= 7) checks.push({ field: "phone", ok: digits(l.phone).length >= 7 && digits(l.phone).slice(-8) === digits(facts.phone).slice(-8), listing: l.phone, fact: facts.phone });
  if (facts.url) checks.push({ field: "website", ok: !!host(l.website) && host(l.website) === host(facts.url), listing: l.website, fact: facts.url });
  if (facts.locations?.length && l.address) checks.push({ field: "address", ok: facts.locations.some((x) => norm(l.address).includes(norm(x)) || norm(x).includes(norm(l.address))), listing: l.address, fact: facts.locations.join("; ") });
  return { checks, mismatches: checks.filter((c) => !c.ok).map((c) => c.field) };
}

/** What changed between two listing snapshots (categories added/removed, name/phone/address/website/hours edited). null previous = nothing to compare. */
export function listingChanges(prev: Listing | null, cur: Listing) {
  if (!prev) return null;
  const changed: { field: string; from: string | null; to: string | null }[] = [];
  for (const f of ["name", "phone", "address", "website", "hours"] as const) if (norm(prev[f]) !== norm(cur[f])) changed.push({ field: f, from: prev[f], to: cur[f] });
  const p = new Set(prev.categories.map(norm)), c = new Set(cur.categories.map(norm));
  return { changed, categoriesAdded: cur.categories.filter((x) => !p.has(norm(x))), categoriesRemoved: prev.categories.filter((x) => !c.has(norm(x))) };
}
