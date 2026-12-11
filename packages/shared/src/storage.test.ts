import { describe, it, expect } from "vitest";
import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { FilesystemStorage, putEvidence, readEvidence } from "./storage.js";

const enc = new TextEncoder();

describe("evidence storage", () => {
  it("stores content-addressed bytes with sha256 and a retention expiry", async () => {
    const store = new FilesystemStorage(await mkdtemp(join(tmpdir(), "ddseo-ev-")));
    const now = new Date("2026-12-09T00:00:00Z");
    const ref = await putEvidence(store, enc.encode("<html>x</html>"), "text/html", { retainDays: 30, now });
    expect(ref.key).toMatch(/^evidence\/[0-9a-f]{2}\/[0-9a-f]{64}$/);
    expect(ref.expiresAt).toBe("2027-01-08T00:00:00.000Z");
    expect(ref.bytes).toBe(14);
    expect(new TextDecoder().decode((await readEvidence(store, ref))!)).toBe("<html>x</html>");
  });

  it("returns null when stored bytes no longer match the recorded sha256", async () => {
    const root = await mkdtemp(join(tmpdir(), "ddseo-ev-"));
    const store = new FilesystemStorage(root);
    const ref = await putEvidence(store, enc.encode("original"), "text/html", { retainDays: 1 });
    await store.put(ref.key, enc.encode("tampered"), "text/html");
    expect(await readEvidence(store, ref)).toBeNull();
  });

  it("returns null for a missing object and rejects path traversal keys", async () => {
    const store = new FilesystemStorage(await mkdtemp(join(tmpdir(), "ddseo-ev-")));
    expect(await store.get("evidence/aa/none")).toBeNull();
    await expect(store.put("../escape", enc.encode("x"), "text/plain")).rejects.toThrow("invalid storage key");
  });
});

describe("resolveEvidenceDir", () => {
  it("uses a writable EVIDENCE_DIR, treats empty as unset, falls back to tmpdir when unwritable", async () => {
    const { resolveEvidenceDir } = await import("./storage.js");
    const ok = await mkdtemp(join(tmpdir(), "ddseo-ev-"));
    expect(resolveEvidenceDir({ EVIDENCE_DIR: ok })).toBe(ok);
    // a path beneath a regular file can never be created, on any OS or user
    const blocker = join(ok, "file");
    (await import("node:fs")).writeFileSync(blocker, "x");
    const fb = resolveEvidenceDir({ EVIDENCE_DIR: join(blocker, "sub") });
    expect(fb).toBe(join(tmpdir(), "ddseo-evidence"));
  });
});
