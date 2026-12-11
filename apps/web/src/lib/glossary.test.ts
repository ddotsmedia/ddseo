import { describe, it, expect } from "vitest";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { GLOSSARY } from "./glossary";

function walk(d: string): string[] { return readdirSync(d).flatMap((n) => { const p = join(d, n); return statSync(p).isDirectory() ? walk(p) : /\.tsx$/.test(n) ? [p] : []; }); }

describe("metric glossary", () => {
  it("every metric key rendered with <MT k=...> has an en and ar definition", () => {
    const used = new Set<string>();
    for (const f of walk(join(__dirname, ".."))) for (const m of readFileSync(f, "utf8").matchAll(/<MT k="([a-z0-9_]+)"/g)) used.add(m[1]!);
    expect(used.size).toBeGreaterThan(20);
    for (const k of used) { expect(GLOSSARY[k], k).toBeTruthy(); expect(GLOSSARY[k]!.en.length, k).toBeGreaterThan(10); expect(GLOSSARY[k]!.ar.length, k).toBeGreaterThan(10); }
  });
  it("every versioned shared metric has a glossary entry", () => { const src = readFileSync(join(__dirname, "../../../../packages/shared/src/metrics.ts"), "utf8");
    const keys = [...src.match(/METRIC_VERSIONS = {([^}]*)}/)![1]!.matchAll(/([a-z_]+): [0-9]+/g)].map((m) => m[1]!);
    expect(keys.length).toBeGreaterThan(3);
    for (const k of keys) expect(GLOSSARY[k], k).toBeTruthy(); });
});
