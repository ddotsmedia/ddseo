import type { ProviderResult, SerpItem, SerpProvider, SerpQuery } from "./index.js";
import { estimateSerpUsd } from "./index.js";

const BASE = "https://api.dataforseo.com/v3";
const DFS_OK = 20000;

type Fetch = typeof fetch;
interface DfsTask { id?: string; status_code: number; cost?: number; result?: { items?: { type: string; rank_absolute?: number; url?: string; domain?: string; title?: string }[] }[] | null }
interface DfsBody { status_code: number; cost?: number; tasks?: DfsTask[] }

/** DataForSEO Google organic SERP. Credentials come from env at construction; fetch is injected so tests never go online. */
export class DataForSeoSerp implements SerpProvider {
  constructor(private readonly auth: { login: string; password: string }, private readonly fetchFn: Fetch = fetch) {}

  estimateUsd(q: SerpQuery[], priority: "standard" | "live"): number { return estimateSerpUsd(q.length, priority); }

  private headers() {
    return { authorization: `Basic ${Buffer.from(`${this.auth.login}:${this.auth.password}`).toString("base64")}`, "content-type": "application/json" };
  }
  private payload(q: SerpQuery) {
    return [{ keyword: q.keyword, location_code: q.locationCode, language_code: q.languageCode, device: q.device, depth: q.depth }];
  }
  private result(data: SerpItem[] | null, status: ProviderResult<SerpItem[]>["status"], endpoint: string, cost: number, chargeRef: string | null): ProviderResult<SerpItem[]> {
    return { data, status, infoClass: "observed", source: "dataforseo", endpoint, method: "provider_serp", methodology: "Google organic SERP via DataForSEO; rank = rank_absolute", observedAt: new Date(), costUnits: 1, costUsd: cost, chargeRef };
  }
  private items(t: DfsTask): SerpItem[] | null {
    const items = t.result?.[0]?.items;
    if (!items) return null;
    return items.filter((i) => i.url && i.domain && typeof i.rank_absolute === "number")
      .map((i) => ({ rank: i.rank_absolute!, url: i.url!, domain: i.domain!, type: i.type, ...(i.title ? { title: i.title } : {}) }));
  }

  /** Live (priority) call: one request, result inline. */
  async fetch(q: SerpQuery, priority: "standard" | "live"): Promise<ProviderResult<SerpItem[]>> {
    if (priority === "standard") return this.standard(q);
    const endpoint = "serp_live";
    try {
      const res = await this.fetchFn(`${BASE}/serp/google/organic/live/advanced`, { method: "POST", headers: this.headers(), body: JSON.stringify(this.payload(q)) });
      if (res.status === 401 || res.status === 403) return this.result(null, "refused", endpoint, 0, null);
      if (!res.ok) return this.result(null, "failed", endpoint, 0, null);
      const body = (await res.json()) as DfsBody;
      const t = body.tasks?.[0];
      if (body.status_code !== DFS_OK || !t || t.status_code !== DFS_OK) return this.result(null, "failed", endpoint, 0, t?.id ?? null);
      const items = this.items(t);
      return items && items.length ? this.result(items, "ok", endpoint, t.cost ?? body.cost ?? 0, t.id ?? null) : this.result(null, "no_data", endpoint, t.cost ?? 0, t.id ?? null);
    } catch {
      return this.result(null, "failed", endpoint, 0, null);
    }
  }

  /** Standard queue: post a task, then poll task_get until ready or attempts run out (caller may resume with the returned chargeRef). */
  private async standard(q: SerpQuery, attempts = 5, waitMs = 2000): Promise<ProviderResult<SerpItem[]>> {
    const endpoint = "serp_standard";
    try {
      const post = await this.fetchFn(`${BASE}/serp/google/organic/task_post`, { method: "POST", headers: this.headers(), body: JSON.stringify(this.payload(q).map((p) => ({ ...p, priority: 1 }))) });
      if (post.status === 401 || post.status === 403) return this.result(null, "refused", endpoint, 0, null);
      const pb = (await post.json()) as DfsBody;
      const id = pb.tasks?.[0]?.id;
      if (!post.ok || !id) return this.result(null, "failed", endpoint, 0, null);
      for (let i = 0; i < attempts; i++) {
        const res = await this.fetchFn(`${BASE}/serp/google/organic/task_get/advanced/${id}`, { headers: this.headers() });
        const body = (await res.json()) as DfsBody;
        const t = body.tasks?.[0];
        if (t?.status_code === DFS_OK) {
          const items = this.items(t);
          return items && items.length ? this.result(items, "ok", endpoint, t.cost ?? pb.tasks?.[0]?.cost ?? 0, id) : this.result(null, "no_data", endpoint, t.cost ?? 0, id);
        }
        if (t && t.status_code !== 40602 && t.status_code !== 20100) return this.result(null, "failed", endpoint, 0, id); // 40602 = in queue, 20100 = created
        if (waitMs) await new Promise((r) => setTimeout(r, waitMs));
      }
      return this.result(null, "failed", endpoint, 0, id);
    } catch {
      return this.result(null, "failed", endpoint, 0, null);
    }
  }
}
