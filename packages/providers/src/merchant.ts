import type { FetchFn } from "./google.js";

export interface MerchantIssue { offerId: string; code: string; severity: "error" | "warning" | "info"; description: string; attribute: string | null }
export interface MerchantStatus { products: number; disapproved: number; withIssues: number; issues: MerchantIssue[]; truncated: boolean }
export class MerchantError extends Error { constructor(public readonly reason: "unauthorized" | "forbidden" | "unavailable", m: string) { super(m); this.name = "MerchantError"; } }

/** Pure: Merchant API product list -> issue summary. A product with no status object is unknown, not approved. */
export function summariseProducts(products: Record<string, any>[]): Omit<MerchantStatus, "truncated"> {
  const issues: MerchantIssue[] = [];
  let disapproved = 0, withIssues = 0;
  for (const p of products) {
    const st = p.productStatus;
    if (!st) continue;
    const its = (st.itemLevelIssues ?? []) as Record<string, any>[];
    const offerId = String(p.offerId ?? p.name ?? "").split("/").pop() ?? "";
    if (its.length) withIssues++;
    if ((st.destinationStatuses ?? []).some((d: any) => (d.disapprovedCountries ?? []).length > 0) || its.some((i) => String(i.severity ?? "").toLowerCase().includes("disapprov"))) disapproved++;
    for (const i of its) issues.push({ offerId, code: String(i.code ?? "unknown"), severity: /error|disapprov/i.test(String(i.severity)) ? "error" : /warn|demot/i.test(String(i.severity)) ? "warning" : "info", description: String(i.description ?? i.detail ?? "").slice(0, 300), attribute: i.attribute ?? null });
  }
  return { products: products.length, disapproved, withIssues, issues };
}

/** Product feed disapprovals and issues from the Merchant API with the customer's own token. At most 5 pages of 250 products per sync. */
export async function merchantStatus(token: string, accountId: string, fetchFn: FetchFn = fetch): Promise<MerchantStatus> {
  if (!/^\d{4,20}$/.test(accountId)) throw new MerchantError("forbidden", "invalid merchant id");
  const all: Record<string, any>[] = [];
  let page: string | undefined, truncated = false;
  for (let i = 0; i < 5; i++) {
    const u = new URL(`https://merchantapi.googleapis.com/products/v1/accounts/${accountId}/products`);
    u.searchParams.set("pageSize", "250"); if (page) u.searchParams.set("pageToken", page);
    let res: Response;
    try { res = await fetchFn(u.toString(), { headers: { authorization: `Bearer ${token}` } }); } catch { throw new MerchantError("unavailable", "Merchant API could not be reached"); }
    if (res.status === 401) throw new MerchantError("unauthorized", "token rejected");
    if (res.status === 403) throw new MerchantError("forbidden", "no access to this merchant account");
    if (!res.ok) throw new MerchantError("unavailable", "Merchant API error");
    const b = (await res.json()) as { products?: Record<string, any>[]; nextPageToken?: string };
    all.push(...(b.products ?? []));
    if (!b.nextPageToken) return { ...summariseProducts(all), truncated };
    page = b.nextPageToken;
  }
  return { ...summariseProducts(all), truncated: true };
}
