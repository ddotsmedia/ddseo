import { reserveBudget, settleBudget, releaseBudget, BudgetExceededError } from "@ddseo/db";
import { GbpError, MAPS_EST_USD_PER_POINT, MAPS_ENDPOINT, gbpLocations, gbpReviewSummary, type MapsMatch, type MapsRank, type ProviderResult } from "@ddseo/providers";
import { LOCAL_VERSION, buildGrid } from "@ddseo/shared";
import type pg from "pg";
import { getAccessToken, type CollectDeps } from "./collect.js";
import { storeTaskObservation, type TaskHandler } from "./tasks.js";

export type MapsFn = (q: { keyword: string; lat: number; lng: number; languageCode?: string }, m: MapsMatch) => Promise<ProviderResult<MapsRank>>;
const DFS = { source: "dataforseo", infoClass: "observed" as const, method: "provider_labs" as const };

/** One local ranking grid: every point is a separate stored observation; failed points carry no value and are never read as "not found". Budget is reserved for the whole run first. */
export const localGridTask = (deps: { maps: MapsFn; pool?: pg.Pool }): TaskHandler => async (ctx) => {
  const p = ctx.params as { runId: string; keyword: string; lat: number; lng: number; size: number; spacingKm: number; businessName: string; domain?: string | null; placeId?: string | null; languageCode?: string };
  const points = buildGrid({ lat: p.lat, lng: p.lng }, p.size, p.spacingKm);
  const base = { source: "dataforseo", infoClass: "observed" as const, method: "provider_labs" as const };
  await ctx.tx((db) => storeTaskObservation(db, ctx.orgId, ctx.projectId, "local_grid_run", p.runId, "ok", { version: LOCAL_VERSION, keyword: p.keyword, center: { lat: p.lat, lng: p.lng }, size: p.size, spacingKm: p.spacingKm, businessName: p.businessName, points: points.length }, base));
  let reservation: string;
  try { reservation = await reserveBudget(ctx.orgId, points.length * MAPS_EST_USD_PER_POINT, { pool: deps.pool }); }
  catch (e) { if (e instanceof BudgetExceededError) return { status: "budget_exceeded", measured: 0 }; throw e; }
  let spent = 0, measured = 0;
  for (const pt of points) {
    const r = await deps.maps({ keyword: p.keyword, lat: pt.lat, lng: pt.lng, languageCode: p.languageCode }, { name: p.businessName, domain: p.domain, placeId: p.placeId });
    spent += r.costUsd;
    const ok = r.status === "ok" && r.data;
    if (ok) measured++;
    await ctx.tx((db) => storeTaskObservation(db, ctx.orgId, ctx.projectId, "local_grid_point", `${p.runId}:${pt.id}`, ok ? "ok" : "failed", ok ? { runId: p.runId, pointId: pt.id, rank: r.data!.rank } : null, base));
  }
  if (spent > 0) await settleBudget(ctx.orgId, reservation, { provider: "dataforseo", unit: MAPS_ENDPOINT, quantity: points.length, costUsd: spent, chargeRef: `grid:${p.runId}`, pool: deps.pool });
  else await releaseBudget(ctx.orgId, reservation, { pool: deps.pool });
  return { status: "done", measured, points: points.length };
};
void DFS;

const GBP = { source: "google-business-profile", infoClass: "connected" as const, method: "connector_api" as const };
/** Google Business Profile sync with the customer's own token: listing details (name, phone, address, website, categories, hours) and the review summary. */
export const gbpSyncTask = (deps: CollectDeps): TaskHandler => async (ctx) => {
  const { connectorId, accountId, locationId } = ctx.params as { connectorId: string; accountId: string; locationId?: string };
  const token = await ctx.tx((db) => getAccessToken(db, connectorId, deps));
  const fail = (status: "failed" | "unavailable") => ctx.tx((db) => storeTaskObservation(db, ctx.orgId, ctx.projectId, "gbp_listing", accountId, status, null, GBP));
  if (!token) { await fail("unavailable"); return { status: "unavailable" }; }
  try {
    const locs = await gbpLocations(token, accountId, deps.fetchFn);
    const loc = locationId ? locs.find((l) => l.locationId === locationId) : locs[0];
    if (!loc) { await fail("unavailable"); return { status: "not_found" }; }
    await ctx.tx((db) => storeTaskObservation(db, ctx.orgId, ctx.projectId, "gbp_listing", loc.locationId, "ok", loc, GBP));
    const rv = await gbpReviewSummary(token, accountId, loc.locationId, deps.fetchFn).catch(() => null);
    if (rv && (rv.rating !== null || rv.count !== null)) await ctx.tx((db) => storeTaskObservation(db, ctx.orgId, ctx.projectId, "review_summary", "google-business-profile", "ok", { platform: "google (business profile)", ...rv }, GBP));
    return { status: "ok", locations: locs.length };
  } catch (e) {
    if (!(e instanceof GbpError)) throw e;
    await fail(e.reason === "unavailable" ? "failed" : "unavailable");
    return { status: e.reason };
  }
};
