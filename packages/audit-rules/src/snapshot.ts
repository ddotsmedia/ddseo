import { createHash } from "node:crypto";
import type { Finding } from "./types.js";

/** Report snapshot v0: frozen finding ids plus a self-contained HTML page. Pure; no network, no DB. */
export interface SnapshotMeta { projectName: string; createdAt: string; isDemo: boolean }
export interface Snapshot { snapshotId: string; findingIds: string[]; html: string }

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

/** Stable finding id: same rule, template and affected URL set always give the same id. */
export function findingId(f: Finding): string {
  const urls = f.urls.map((u) => u.url).sort().join("\n");
  return createHash("sha256").update(`${f.ruleId}|${f.ruleVersion}|${f.templateKey}|${urls}`).digest("hex").slice(0, 32);
}

const SEVERITY_ORDER = { critical: 0, high: 1, medium: 2, low: 3 } as const;

export function freezeSnapshot(findings: Finding[], meta: SnapshotMeta): Snapshot {
  const rows = findings
    .map((f) => ({ f, id: findingId(f) }))
    .sort((a, b) => SEVERITY_ORDER[a.f.severity] - SEVERITY_ORDER[b.f.severity] || a.id.localeCompare(b.id));
  const findingIds = rows.map((r) => r.id);
  const snapshotId = createHash("sha256").update(findingIds.join(",")).digest("hex").slice(0, 16);
  const body = rows.map(({ f, id }) => `
    <section id="f-${id}">
      <h2>${esc(f.title)} <small>(${esc(f.severity)}, ${esc(f.ruleId)} v${f.ruleVersion})</small></h2>
      <p>${esc(f.recommendation)}</p>
      <p>URLs: ${f.urls.length}</p>
      <ul>${f.urls.map((u) => `<li>${esc(u.url)}</li>`).join("")}</ul>
    </section>`).join("");
  const html = `<!doctype html>
<html lang="en">
<head><meta charset="utf-8"><title>${esc(meta.projectName)} — snapshot ${snapshotId}</title></head>
<body>
  ${meta.isDemo ? `<p class="badge">Sample data</p>` : ""}
  <h1>${esc(meta.projectName)}</h1>
  <p>Snapshot ${snapshotId} · created ${esc(meta.createdAt)} · ${findingIds.length} findings</p>
  ${body}
</body>
</html>`;
  return { snapshotId, findingIds, html };
}
