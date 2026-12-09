import { describe, it, expect } from "vitest";
import { decryptSecret, encKeyFromEnv, encryptSecret, signState, verifyState } from "./crypto.js";

const KEY = Buffer.alloc(32, 7);

describe("token encryption", () => {
  it("round-trips and never stores plaintext", () => {
    const blob = encryptSecret("refresh-token-123", KEY, "connector:1");
    expect(blob.toString("utf8")).not.toContain("refresh-token-123");
    expect(decryptSecret(blob, KEY, "connector:1")).toBe("refresh-token-123");
  });
  it("uses a fresh IV each time", () => {
    expect(encryptSecret("x", KEY).equals(encryptSecret("x", KEY))).toBe(false);
  });
  it("rejects a wrong key, tampered bytes, or a different AAD", () => {
    const blob = encryptSecret("secret", KEY, "a");
    expect(() => decryptSecret(blob, Buffer.alloc(32, 8), "a")).toThrow();
    expect(() => decryptSecret(blob, KEY, "b")).toThrow();
    const bad = Buffer.from(blob); bad[bad.length - 1] ^= 1;
    expect(() => decryptSecret(bad, KEY, "a")).toThrow();
  });
  it("requires a 64-hex-char key", () => {
    expect(() => encKeyFromEnv({ TOKEN_ENC_KEY: "short" } as NodeJS.ProcessEnv)).toThrow();
    expect(encKeyFromEnv({ TOKEN_ENC_KEY: "ab".repeat(32) } as NodeJS.ProcessEnv)).toHaveLength(32);
  });
});

describe("signed OAuth state", () => {
  it("verifies a fresh state and returns its payload", () => {
    const s = signState({ orgId: "o", userId: "u" }, KEY);
    expect(verifyState<{ orgId: string }>(s, KEY)?.orgId).toBe("o");
  });
  it("rejects tampering, a wrong key and expiry", () => {
    const s = signState({ orgId: "o" }, KEY, 60, 1_000_000);
    const [body, sig] = s.split(".");
    const forged = Buffer.from(JSON.stringify({ orgId: "evil", exp: 9_999_999_999 })).toString("base64url");
    expect(verifyState(`${forged}.${sig}`, KEY, 1_000_000)).toBeNull();
    expect(verifyState(s, Buffer.alloc(32, 9), 1_000_000)).toBeNull();
    expect(verifyState(s, KEY, 1_000_000 + 61_000)).toBeNull();
    expect(verifyState(`${body}.`, KEY)).toBeNull();
  });
});
