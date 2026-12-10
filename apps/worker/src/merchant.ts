import { MerchantError, merchantStatus } from "@ddseo/providers";
import { getAccessToken, type CollectDeps } from "./collect.js";
import { storeTaskObservation, type TaskHandler } from "./tasks.js";

const OPTS = { source: "google-merchant", infoClass: "connected" as const, method: "connector_api" as const };
/** Merchant feed sync with the customer's Google token. Failures store a valueless observation (unavailable or failed), never zeros. */
export const merchantTask = (deps: CollectDeps): TaskHandler => async (ctx) => {
  const connectorId = String(ctx.params.connectorId ?? ""), merchantId = String(ctx.params.merchantId ?? "");
  const token = await ctx.tx((db) => getAccessToken(db, connectorId, deps));
  if (!token) { await ctx.tx((db) => storeTaskObservation(db, ctx.orgId, ctx.projectId, "merchant_status", merchantId, "unavailable", null, OPTS)); return { status: "unavailable" }; }
  try {
    const s = await merchantStatus(token, merchantId, deps.fetchFn);
    await ctx.tx((db) => storeTaskObservation(db, ctx.orgId, ctx.projectId, "merchant_status", merchantId, "ok", { ...s, issues: s.issues.slice(0, 200) }, OPTS));
    return { status: "ok", products: s.products };
  } catch (e) {
    if (!(e instanceof MerchantError)) throw e;
    await ctx.tx((db) => storeTaskObservation(db, ctx.orgId, ctx.projectId, "merchant_status", merchantId, e.reason === "unavailable" ? "failed" : "unavailable", null, OPTS));
    return { status: e.reason };
  }
};
