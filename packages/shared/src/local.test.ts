import { describe, it, expect } from "vitest";
import { buildGrid, gridSummary, listingChanges, napConsistency, type Listing } from "./local.js";

describe("local grid", () => {
  it("is reproducible, centred and evenly spaced; invalid input is refused", () => {
    const g = buildGrid({ lat: 25.2048, lng: 55.2708 }, 5, 2);
    expect(g).toHaveLength(25); expect(g).toEqual(buildGrid({ lat: 25.2048, lng: 55.2708 }, 5, 2));
    expect(g.find((p) => p.id === "r2c2")).toMatchObject({ lat: 25.2048, lng: 55.2708 });
    const d = (a: { lat: number; lng: number }, b: { lat: number; lng: number }) => Math.hypot((a.lat - b.lat) * 111.2, (a.lng - b.lng) * 111.2 * Math.cos((a.lat * Math.PI) / 180));
    expect(d(g[12]!, g[13]!)).toBeCloseTo(2, 1); expect(d(g[12]!, g[17]!)).toBeCloseTo(2, 1);
    expect(() => buildGrid({ lat: 0, lng: 0 }, 4, 2)).toThrow(); expect(() => buildGrid({ lat: 0, lng: 0 }, 5, 100)).toThrow(); expect(() => buildGrid({ lat: 95, lng: 0 }, 5, 2)).toThrow();
  });
  it("summary: failed points are unknown (excluded), 'not found' is a real result, none measured = null", () => {
    const s = gridSummary([{ id: "a", rank: 1, status: "ok" }, { id: "b", rank: 8, status: "ok" }, { id: "c", rank: null, status: "ok" }, { id: "d", rank: null, status: "failed" }, { id: "e", rank: 2, status: "ok" }]);
    expect(s).toMatchObject({ points: 5, measured: 4, top3Share: 0.5, top10Share: 0.75, notFoundShare: 0.25, avgRank: 3.7 });
    expect(gridSummary([{ id: "x", rank: null, status: "failed" }])).toMatchObject({ measured: 0, top3Share: null, avgRank: null });
  });
});
describe("listing consistency and changes", () => {
  const l: Listing = { name: "Acme Dental Clinic", phone: "+971 4 123 4567", address: "Shop 4, Marina Walk, Dubai", website: "https://www.acme-dental.ae/", categories: ["Dentist", "Teeth whitening service"], hours: "Mon-Fri 9-6" };
  it("compares only confirmed facts and flags real differences", () => {
    expect(napConsistency({ name: "Acme Dental Clinic", phone: "04 123 4567", url: "https://acme-dental.ae", locations: ["Marina Walk, Dubai"] }, l).mismatches).toEqual([]);
    expect(napConsistency({ name: "Acme Dental", phone: "+971 4 999 0000", url: "https://other.ae", locations: ["Abu Dhabi"] }, l).mismatches).toEqual(["name", "phone", "website", "address"]);
    expect(napConsistency({ name: "Acme Dental Clinic" }, { ...l, phone: null }).checks.map((c) => c.field)).toEqual(["name"]);   // no phone fact: not checked
  });
  it("detects category and detail changes; nothing to compare on the first snapshot", () => {
    expect(listingChanges(null, l)).toBeNull();
    const c = listingChanges(l, { ...l, categories: ["Dentist", "Cosmetic dentist"], phone: "+971 4 000 0000" })!;
    expect(c.categoriesAdded).toEqual(["Cosmetic dentist"]); expect(c.categoriesRemoved).toEqual(["Teeth whitening service"]); expect(c.changed.map((x) => x.field)).toEqual(["phone"]);
    expect(listingChanges(l, { ...l, name: "ACME  dental clinic" })!.changed).toEqual([]);                         // case and spacing are not changes
  });
});
