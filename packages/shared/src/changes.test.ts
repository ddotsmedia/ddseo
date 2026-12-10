import { describe, it, expect } from "vitest";
import { canTransition, dueForDelivery, fieldPresent, normaliseValue, previewDiff, valueHash } from "./changes.js";

describe("change delivery rules", () => {
  it("hashes ignore whitespace differences; absent equals empty", () => {
    expect(valueHash("  Hello   world ")).toBe(valueHash("Hello world")); expect(valueHash(null)).toBe(valueHash("")); expect(valueHash("a")).not.toBe(valueHash("b"));
    expect(normaliseValue("a\n\t b")).toBe("a b");
  });
  it("preview shows removed and added lines; an addition has no removed line", () => {
    expect(previewDiff("title", "Old", "New").text).toBe("- Old\n+ New");
    expect(previewDiff("jsonld", null, "{}")).toMatchObject({ isAddition: true, lines: [{ op: "+", text: "{}" }] });
  });
  it("state machine: nothing is applied before approval; terminal states stay terminal", () => {
    expect(canTransition("pending_approval", "delivered")).toBe(false); expect(canTransition("pending_approval", "applied")).toBe(false);
    expect(canTransition("pending_approval", "approved")).toBe(true); expect(canTransition("approved", "delivered")).toBe(true); expect(canTransition("delivered", "applied")).toBe(true);
    expect(canTransition("applied", "rollback_requested")).toBe(true); expect(canTransition("rolled_back", "approved")).toBe(false); expect(canTransition("rejected", "approved")).toBe(false);
    expect(canTransition("rollback_requested", "rolled_back")).toBe(true); expect(canTransition("rollback_requested", "rollback_conflict")).toBe(true);
  });
  it("delivery: approved is due now, scheduled only when its time has come, paused and pending never", () => {
    const now = new Date("2026-12-10T10:00:00Z");
    expect(dueForDelivery({ status: "approved", scheduled_for: null }, now)).toBe(true);
    expect(dueForDelivery({ status: "scheduled", scheduled_for: "2026-12-10T09:00:00Z" }, now)).toBe(true);
    expect(dueForDelivery({ status: "scheduled", scheduled_for: "2026-12-11T09:00:00Z" }, now)).toBe(false);
    for (const s of ["pending_approval", "paused", "rejected", "applied", "verified"] as const) expect(dueForDelivery({ status: s, scheduled_for: null }, now)).toBe(false);
    expect(dueForDelivery({ status: "rollback_requested", scheduled_for: null }, now)).toBe(true);
  });
  it("verification reads the live value out of the HTML", () => {
    const html = `<html><head><title> New  title </title><meta name="description" content="New desc"><script type="application/ld+json" data-ddseo="c1">{}</script></head><body><a href="/related">r</a></body></html>`;
    expect(fieldPresent(html, "title", "c1", "New title")).toEqual({ present: true, value: "New title" });
    expect(fieldPresent(html, "title", "c1", "Other").present).toBe(false);
    expect(fieldPresent(html, "meta_description", "c1", "New desc").present).toBe(true);
    expect(fieldPresent(html, "jsonld", "c1", "{}").present).toBe(true); expect(fieldPresent(html, "jsonld", "c2", "{}").present).toBe(false);
    expect(fieldPresent(html, "internal_link", "c1", JSON.stringify({ href: "/related", anchor: "r" })).present).toBe(true);
    expect(fieldPresent("<html></html>", "title", "c", "x")).toEqual({ present: false, value: null });
  });
});
