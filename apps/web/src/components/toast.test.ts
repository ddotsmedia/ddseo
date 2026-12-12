import { describe, expect, it } from "vitest";
import { capToasts, shouldShowToast, TOAST_DEDUPE_MS } from "./toast";

describe("toast dedupe and cap", () => {
  it("drops an identical toast within 3 s, shows it again after", () => {
    const seen = new Map<string, number>();
    expect(shouldShowToast(seen, "Saved", "ok", 1000)).toBe(true);
    expect(shouldShowToast(seen, "Saved", "ok", 1000 + TOAST_DEDUPE_MS - 1)).toBe(false);
    expect(shouldShowToast(seen, "Saved", "ok", 1000 + TOAST_DEDUPE_MS)).toBe(true);
  });
  it("different text is never a duplicate", () => {
    const seen = new Map<string, number>();
    expect(shouldShowToast(seen, "Saved", "ok", 0)).toBe(true);
    expect(shouldShowToast(seen, "Failed", "error", 0)).toBe(true);
  });
  it("at most two visible, newest kept", () => {
    expect(capToasts(["a", "b", "c"])).toEqual(["b", "c"]);
    expect(capToasts(["a"])).toEqual(["a"]);
  });
});
