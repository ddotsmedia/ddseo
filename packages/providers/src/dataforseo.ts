import type { ProviderResult, SerpEngine, SerpItem, SerpProvider, SerpQuery } from "./index.js";
import { estimateSerpUsd } from "./index.js";

const BASE = "https://api.dataforseo.com/v3";
const DFS_OK = 20000;

type Fetch = typeof fetch;
interface DfsRawItem { channel_name?: string; type: string; rank_absolute?: number; url?: string; domain?: string; title?: string; references?: { url?: string; domain?: string }[]; items?: { title?: string; expanded_element?: { url?: string; domain?: string }[] }[] }
interface DfsTask { id?: string; status_code: number; cost?: number; result?: { items?: DfsRawItem[] }[] | null }
interface DfsBody { status_code: number; cost?: number; tasks?: DfsTask[] }

/** DataForSEO Google organic SERP. Credentials come from env at construction; fetch is injected so tests never go online. */
export class DataForSeoSerp implements SerpProvider {
  constructor(private readonly auth: { login: string; password: string }, private readonly fetchFn: Fetch = fetch) {}

  estimateUsd(q: SerpQuery[], priority: "standard" | "live"): number { return estimateSerpUsd(q.length, priority); }

  private headers() {
    return { authorization: `Basic ${Buffer.from(`${this.auth.login}:${this.auth.password}`).toString("base64")}`, "content-type": "application/json" };
  }
  private payload(q: SerpQuery) {
    const loc = q.locationName ? { location_name: q.locationName } : { location_code: q.locationCode };
    return [{ keyword: q.keyword, ...loc, language_code: q.languageCode, device: q.device, depth: q.depth }];
  }
  private result(engine: SerpEngine, data: SerpItem[] | null, status: ProviderResult<SerpItem[]>["status"], endpoint: string, cost: number, chargeRef: string | null): ProviderResult<SerpItem[]> {
    return { data, status, infoClass: "observed", source: "dataforseo", endpoint, method: "provider_serp", methodology: `${engine === "google" ? "Google" : engine[0]!.toUpperCase() + engine.slice(1)} ${engine === "youtube" ? "video" : "organic"} SERP via DataForSEO; rank = rank_absolute`, observedAt: new Date(), costUnits: 1, costUsd: cost, chargeRef };
  }
  private items(t: DfsTask): SerpItem[] | null {
    const items = t.result?.[0]?.items;
    if (!items) return null;
    const out: SerpItem[] = [];
    for (const i of items) {
      if (typeof i.rank_absolute !== "number") continue;
      // SERP feature blocks are kept as pseudo-items so visibility can be computed later from the stored evidence.
      if (i.type === "ai_overview") out.push({ rank: i.rank_absolute, url: "", domain: "", type: "ai_overview", ...(i.title ? { title: i.title } : {}), sources: (i.references ?? []).filter((r) => r.url && r.domain).map((r) => ({ url: r.url!, domain: r.domain! })) });
      else if (i.type === "people_also_ask") for (const e of i.items ?? []) out.push({ rank: i.rank_absolute, url: "", domain: "", type: "people_also_ask", ...(e.title ? { title: e.title } : {}), sources: (e.expanded_element ?? []).filter((r) => r.url && r.domain).map((r) => ({ url: r.url!, domain: r.domain! })) });
      else if (i.url && (i.domain || i.type.startsWith("youtube"))) out.push({ rank: i.rank_absolute, url: i.url, domain: i.domain ?? "youtube.com", type: i.type.startsWith("youtube") ? "organic" : i.type, ...(i.title ? { title: i.title } : {}), ...(i.channel_name ? { channel: i.channel_name } : {}) });
    }
    return out;
  }

  /** Live (priority) call: one request, result inline. */
  async fetch(q: SerpQuery, priority: "standard" | "live"): Promise<ProviderResult<SerpItem[]>> {
    const eng = q.engine ?? "google";
    if (priority === "standard" && eng !== "youtube") return this.standard(q);   // YouTube SERP has no standard queue: live only
    const endpoint = eng === "google" ? "serp_live" : `serp_${eng}`;
    try {
      const res = await this.fetchFn(`${BASE}/serp/${eng}/organic/live/advanced`, { method: "POST", headers: this.headers(), body: JSON.stringify(this.payload(q)) });
      if (res.status === 401 || res.status === 403) return this.result(eng, null, "refused", endpoint, 0, null);
      if (!res.ok) return this.result(eng, null, "failed", endpoint, 0, null);
      const body = (await res.json()) as DfsBody;
      const t = body.tasks?.[0];
      if (body.status_code !== DFS_OK || !t || t.status_code !== DFS_OK) return this.result(eng, null, "failed", endpoint, 0, t?.id ?? null);
      const items = this.items(t);
      return items && items.length ? this.result(eng, items, "ok", endpoint, t.cost ?? body.cost ?? 0, t.id ?? null) : this.result(eng, null, "no_data", endpoint, t.cost ?? 0, t.id ?? null);
    } catch {
      return this.result(eng, null, "failed", endpoint, 0, null);
    }
  }

  /** Standard queue: post a task, then poll task_get until ready or attempts run out (caller may resume with the returned chargeRef). */
  private async standard(q: SerpQuery, attempts = 5, waitMs = 2000): Promise<ProviderResult<SerpItem[]>> {
    const eng = q.engine ?? "google";
    const endpoint = eng === "google" ? "serp_standard" : `serp_${eng}`;
    try {
      const post = await this.fetchFn(`${BASE}/serp/${eng}/organic/task_post`, { method: "POST", headers: this.headers(), body: JSON.stringify(this.payload(q).map((p) => ({ ...p, priority: 1 }))) });
      if (post.status === 401 || post.status === 403) return this.result(eng, null, "refused", endpoint, 0, null);
      const pb = (await post.json()) as DfsBody;
      const id = pb.tasks?.[0]?.id;
      if (!post.ok || !id) return this.result(eng, null, "failed", endpoint, 0, null);
      for (let i = 0; i < attempts; i++) {
        const res = await this.fetchFn(`${BASE}/serp/${eng}/organic/task_get/advanced/${id}`, { headers: this.headers() });
        const body = (await res.json()) as DfsBody;
        const t = body.tasks?.[0];
        if (t?.status_code === DFS_OK) {
          const items = this.items(t);
          return items && items.length ? this.result(eng, items, "ok", endpoint, t.cost ?? pb.tasks?.[0]?.cost ?? 0, id) : this.result(eng, null, "no_data", endpoint, t.cost ?? 0, id);
        }
        if (t && t.status_code !== 40602 && t.status_code !== 20100) return this.result(eng, null, "failed", endpoint, 0, id); // 40602 = in queue, 20100 = created
        if (waitMs) await new Promise((r) => setTimeout(r, waitMs));
      }
      return this.result(eng, null, "failed", endpoint, 0, id);
    } catch {
      return this.result(eng, null, "failed", endpoint, 0, null);
    }
  }
}
