import { describe, it, expect } from "vitest";
import { MerchantError, merchantStatus, summariseProducts } from "./merchant.js";

const P1 = { offerId: "sku1", productStatus: { itemLevelIssues: [{ code: "missing_gtin", severity: "warning", description: "Add GTIN", attribute: "gtin" }], destinationStatuses: [] } };
const P2 = { name: "accounts/1/products/sku2", productStatus: { itemLevelIssues: [{ code: "bad_price", severity: "error", description: "Price mismatch" }], destinationStatuses: [{ disapprovedCountries: ["AE"] }] } };
const P3 = { offerId: "sku3" };
const json = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status });
describe("Merchant API product status (fixtures)", () => {
  it("summarises issues; a product with no status is unknown, not approved", () => {
    const s = summariseProducts([P1, P2, P3]);
    expect(s).toMatchObject({ products: 3, disapproved: 1, withIssues: 2 });
    expect(s.issues.map((i) => [i.offerId, i.code, i.severity])).toEqual([["sku1", "missing_gtin", "warning"], ["sku2", "bad_price", "error"]]);
  });
  it("pages through results, sends the bearer token, and maps errors", async () => {
    const urls: string[] = [];
    const f = (async (u: string, init: RequestInit) => { urls.push(u); expect(new Headers(init.headers).get("authorization")).toBe("Bearer tok"); return urls.length === 1 ? json({ products: [P1], nextPageToken: "n2" }) : json({ products: [P2] }); }) as unknown as typeof fetch;
    const r = await merchantStatus("tok", "12345", f);
    expect(r).toMatchObject({ products: 2, truncated: false }); expect(urls[1]).toContain("pageToken=n2");
    await expect(merchantStatus("t", "12345", (async () => json({}, 401)) as unknown as typeof fetch)).rejects.toMatchObject({ reason: "unauthorized" });
    await expect(merchantStatus("t", "12345", (async () => json({}, 403)) as unknown as typeof fetch)).rejects.toMatchObject({ reason: "forbidden" });
    await expect(merchantStatus("t", "abc")).rejects.toBeInstanceOf(MerchantError);
    const endless = (async () => json({ products: [P3], nextPageToken: "x" })) as unknown as typeof fetch;
    expect((await merchantStatus("t", "12345", endless)).truncated).toBe(true);
  });
});
