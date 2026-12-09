import { describe, it, expect } from "vitest";
import { openTokens, sealTokens } from "./tokens.js";

const KEY = Buffer.alloc(32, 3);
const T = { accessToken: "ya29.access", refreshToken: "1//refresh", expiresAt: "2026-12-10T00:00:00.000Z", scopes: ["s"] };

describe("sealed tokens", () => {
  it("round-trips and hides the token text", () => {
    const blob = sealTokens(T, KEY, "c1");
    expect(blob.toString("utf8")).not.toContain("1//refresh");
    expect(openTokens(blob, KEY, "c1")).toEqual(T);
  });
  it("cannot be opened as a different connector", () => {
    expect(() => openTokens(sealTokens(T, KEY, "c1"), KEY, "c2")).toThrow();
  });
});
