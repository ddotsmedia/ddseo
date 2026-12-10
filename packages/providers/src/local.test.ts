import { describe, it, expect } from "vitest";
import { GbpError, gbpLocations, gbpReviewSummary, mapsRank, normaliseGbpLocation, ownMapsRank, reviewSummary } from "./local.js";

const auth = { login: "l", password: "p" };
const json = (b: unknown, s = 200) => new Response(JSON.stringify(b), { status: s });
const task = (items: unknown[], cost = 0.01) => ({ status_code: 20000, tasks: [{ id: "t", status_code: 20000, cost, result: [{ items }] }] });
const fx = (b: unknown, s = 200) => (async () => json(b, s)) as unknown as typeof fetch;

describe("review ratings (fixtures)", () => {
  it("returns rating and count; a listing with neither is no_data, never 0 stars", async () => {
    const g = await reviewSummary(auth, "google", { keyword: "Acme Dental Dubai" }, fx(task([{ title: "Acme Dental", rating: { value: 4.6, votes_count: 212 } }])));
    expect(g).toMatchObject({ status: "ok", infoClass: "estimated", data: { platform: "google", rating: 4.6, count: 212 } });
    expect((await reviewSummary(auth, "trustpilot", { keyword: "acme.com" }, fx(task([{ title: "Acme", rating: { value: 3.9, votes_count: 40 } }])))).data!.platform).toBe("trustpilot");
    expect((await reviewSummary(auth, "google", { keyword: "x" }, fx(task([{ title: "No ratings yet" }])))).status).toBe("no_data");
    expect((await reviewSummary(auth, "google", { keyword: "x" }, fx({}, 401))).status).toBe("refused");
    expect((await reviewSummary(auth, "google", { keyword: "x" }, fx({}, 500))).data).toBeNull();
  });
});
describe("Maps rank at a point (fixtures)", () => {
  const items = [{ type: "maps_search", rank_group: 1, title: "Rival Clinic", domain: "rival.ae" }, { type: "maps_paid_item", rank_group: 2, title: "Ad" }, { type: "maps_search", rank_group: 2, title: "ACME  Dental", domain: "acme-dental.ae", place_id: "p1" }];
  it("matches by place id, then website host, then exact name; not listed = null (not 0)", () => {
    expect(ownMapsRank(items, { name: "x", placeId: "p1" })).toEqual({ rank: 2, resultsSeen: 2 });
    expect(ownMapsRank(items, { name: "x", domain: "https://www.acme-dental.ae/" }).rank).toBe(2);
    expect(ownMapsRank(items, { name: "acme dental" }).rank).toBe(2);
    expect(ownMapsRank(items, { name: "Someone else", domain: "none.ae" })).toEqual({ rank: null, resultsSeen: 2 });
  });
  it("sends coordinates, maps statuses and treats an empty result list as no data", async () => {
    let sent: any;
    const f = (async (_u: string, init: RequestInit) => { sent = JSON.parse(String(init.body))[0]; return json(task(items, 0.004)); }) as unknown as typeof fetch;
    const r = await mapsRank(auth, { keyword: "dentist", lat: 25.2, lng: 55.27, zoom: 14 }, { name: "Acme Dental" }, f);
    expect(sent.location_coordinate).toBe("25.2,55.27,14z"); expect(r).toMatchObject({ status: "ok", infoClass: "observed", data: { rank: 2 }, costUsd: 0.004 });
    expect((await mapsRank(auth, { keyword: "k", lat: 0, lng: 0 }, { name: "n" }, fx(task([])))).status).toBe("no_data");
    expect((await mapsRank(auth, { keyword: "k", lat: 0, lng: 0 }, { name: "n" }, fx({}, 403))).status).toBe("refused");
  });
});
describe("Google Business Profile (fixtures)", () => {
  const LOC = { name: "locations/998877", title: "Acme Dental", phoneNumbers: { primaryPhone: "+971 4 123 4567" }, websiteUri: "https://acme-dental.ae", categories: { primaryCategory: { displayName: "Dentist" }, additionalCategories: [{ displayName: "Cosmetic dentist" }] }, storefrontAddress: { addressLines: ["Marina Walk"], locality: "Dubai" }, regularHours: { periods: [{ openDay: "MONDAY", openTime: { hours: 9 }, closeTime: { hours: 18 } }] } };
  it("normalises a location and reads the review summary", async () => {
    expect(normaliseGbpLocation(LOC)).toEqual({ locationId: "998877", name: "Acme Dental", phone: "+971 4 123 4567", address: "Marina Walk, Dubai", website: "https://acme-dental.ae", categories: ["Dentist", "Cosmetic dentist"], hours: "MONDAY 09-18" });
    expect(await gbpLocations("tok", "12345", fx({ locations: [LOC] }))).toHaveLength(1);
    expect(await gbpReviewSummary("tok", "12345", "998877", fx({ averageRating: 4.7, totalReviewCount: 90 }))).toEqual({ rating: 4.7, count: 90 });
    expect(await gbpReviewSummary("tok", "12345", "998877", fx({}))).toEqual({ rating: null, count: null });
  });
  it("explains the approval requirement on 403 and rejects bad ids", async () => {
    await expect(gbpLocations("t", "12345", fx({}, 403))).rejects.toMatchObject({ reason: "forbidden", message: expect.stringMatching(/approval/) });
    await expect(gbpLocations("t", "12345", fx({}, 401))).rejects.toMatchObject({ reason: "unauthorized" });
    await expect(gbpLocations("t", "abc")).rejects.toBeInstanceOf(GbpError);
  });
});
