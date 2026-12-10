// DDSEO delivery agent for Cloudflare Workers. It PULLS approved changes from DDSEO and applies them at the edge.
// Safety: a change is applied only if the page's current value still matches the hash DDSEO expects; otherwise it reports a conflict and changes nothing.
// Settings (Worker variables): DDSEO_URL (e.g. https://app.example.com), DDSEO_TOKEN (delivery token from the Changes page).

export const normalise = (s) => (s ?? "").replace(/\s+/g, " ").trim();
export async function sha256Hex(s) {
  const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(normalise(s)));
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");
}
const esc = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const unesc = (s) => String(s).replace(/&quot;/g, '"').replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&");
const marker = (id) => `data-ddseo="${id}"`;

function currentValue(html, change) {
  if (change.field === "title") { const m = /<title[^>]*>([\s\S]*?)<\/title>/i.exec(html); return m ? unesc(m[1].replace(/<[^>]+>/g, "")) : null; }
  if (change.field === "meta_description") { const m = /<meta[^>]+name=["']description["'][^>]*>/i.exec(html); const c = m && /content=["']([^"']*)["']/i.exec(m[0]); return c ? unesc(c[1]) : null; }
  return html.includes(marker(change.id)) ? "present" : null;      // jsonld and internal_link are tracked by our own marker
}
const removeMarked = (html, id) => html.replace(new RegExp(`<(script|p)[^>]*${marker(id).replace(/"/g, '"')}[^>]*>[\\s\\S]*?</\\1>`, "i"), "");

/** Returns { html, result, currentValue }. result: applied | rolled_back | conflict | rollback_conflict | skipped. Never throws on bad input. */
export async function applyChange(html, change) {
  const cur = currentValue(html, change);
  const isRestore = change.op === "restore";
  const curHash = await sha256Hex(cur === "present" ? "" : cur);
  const expected = change.expectCurrentHash;
  if (change.field === "jsonld" || change.field === "internal_link") {
    const has = cur === "present";
    if (!isRestore && has) return { html, result: "skipped", currentValue: cur };       // already applied
    if (isRestore) return has ? { html: removeMarked(html, change.id), result: "rolled_back", currentValue: cur } : { html, result: "rollback_conflict", currentValue: cur };
    const block = change.field === "jsonld"
      ? `<script type="application/ld+json" ${marker(change.id)}>${String(change.value).replace(/<\/script/gi, "<\\/script")}</script>`
      : (() => { const v = JSON.parse(change.value); return `<p ${marker(change.id)}><a href="${esc(v.href)}">${esc(v.anchor)}</a></p>`; })();
    const at = change.field === "jsonld" ? /<\/head>/i : /<\/body>/i;
    return at.test(html) ? { html: html.replace(at, (m) => block + m), result: "applied", currentValue: cur } : { html, result: "conflict", currentValue: cur };
  }
  if (curHash !== expected) return { html, result: isRestore ? "rollback_conflict" : "conflict", currentValue: cur };   // later edit (or page changed): do not overwrite
  const val = change.value === null || change.value === undefined ? null : String(change.value);
  let out = html;
  if (change.field === "title") {
    if (val === null) return { html, result: "skipped", currentValue: cur };
    out = /<title[^>]*>[\s\S]*?<\/title>/i.test(html) ? html.replace(/<title[^>]*>[\s\S]*?<\/title>/i, `<title>${esc(val)}</title>`) : html.replace(/<\/head>/i, `<title>${esc(val)}</title></head>`);
  } else {
    const tag = val === null ? "" : `<meta name="description" content="${esc(val)}">`;
    out = /<meta[^>]+name=["']description["'][^>]*>/i.test(html) ? html.replace(/<meta[^>]+name=["']description["'][^>]*>/i, tag) : html.replace(/<\/head>/i, tag + "</head>");
  }
  return { html: out, result: isRestore ? "rolled_back" : "applied", currentValue: cur };
}

const pathKey = (u) => { try { const x = new URL(u); return x.pathname + x.search; } catch { return u; } };
let cache = { at: 0, changes: [] };
const acked = new Set();
export default {
  async fetch(request, env, ctx) {
    const res = await fetch(request);
    if (!/text\/html/i.test(res.headers.get("content-type") ?? "") || request.method !== "GET") return res;
    if (Date.now() - cache.at > 60_000) {
      try { const m = await fetch(`${env.DDSEO_URL}/api/delivery/manifest`, { headers: { authorization: `Bearer ${env.DDSEO_TOKEN}` } }); cache = { at: Date.now(), changes: m.ok ? (await m.json()).changes : [] }; } catch { cache = { at: Date.now(), changes: [] }; }
    }
    const mine = cache.changes.filter((c) => pathKey(c.url) === pathKey(request.url));
    if (!mine.length) return res;
    let html = await res.text();
    for (const c of mine) {
      const r = await applyChange(html, c);
      html = r.html;
      const key = `${c.id}:${r.result}`;
      if (r.result !== "skipped" && !acked.has(key)) { acked.add(key); ctx.waitUntil(fetch(`${env.DDSEO_URL}/api/delivery/ack`, { method: "POST", headers: { authorization: `Bearer ${env.DDSEO_TOKEN}`, "content-type": "application/json" }, body: JSON.stringify({ changeId: c.id, result: r.result, currentValue: r.currentValue }) })); }
    }
    const headers = new Headers(res.headers); headers.delete("content-length");
    return new Response(html, { status: res.status, headers });
  },
};
