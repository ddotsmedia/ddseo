/** Entity presence: Google Knowledge Graph Search (API key) and Wikidata search (no key). Read-only; DDSEO never edits Wikidata. */
export interface KgEntity { id: string; name: string; types: string[]; url: string | null; score: number | null }
export interface WikidataEntity { id: string; label: string; description: string | null; url: string }
export type EntityResult<T> = { status: "ok"; data: T[] } | { status: "no_data" | "refused" | "failed"; data: null };

export async function kgSearch(fetchFn: typeof fetch, apiKey: string, query: string, lang = "en"): Promise<EntityResult<KgEntity>> {
  if (!apiKey) return { status: "refused", data: null };
  try {
    const res = await fetchFn(`https://kgsearch.googleapis.com/v1/entities:search?query=${encodeURIComponent(query)}&limit=5&languages=${lang}&key=${encodeURIComponent(apiKey)}`);
    if (res.status === 401 || res.status === 403) return { status: "refused", data: null };
    if (!res.ok) return { status: "failed", data: null };
    const b = (await res.json()) as { itemListElement?: { result?: { "@id"?: string; name?: string; "@type"?: string[]; url?: string }; resultScore?: number }[] };
    const data = (b.itemListElement ?? []).flatMap((e) => e.result?.["@id"] && e.result.name ? [{ id: e.result["@id"].replace(/^kg:/, ""), name: e.result.name, types: e.result["@type"] ?? [], url: e.result.url ?? null, score: e.resultScore ?? null }] : []);
    return data.length ? { status: "ok", data } : { status: "no_data", data: null };
  } catch { return { status: "failed", data: null }; }
}

export async function wikidataSearch(fetchFn: typeof fetch, query: string, lang = "en"): Promise<EntityResult<WikidataEntity>> {
  try {
    const res = await fetchFn(`https://www.wikidata.org/w/api.php?action=wbsearchentities&format=json&limit=5&language=${lang}&search=${encodeURIComponent(query)}`);
    if (!res.ok) return { status: "failed", data: null };
    const b = (await res.json()) as { search?: { id: string; label?: string; description?: string; concepturi?: string }[] };
    const data = (b.search ?? []).map((e) => ({ id: e.id, label: e.label ?? e.id, description: e.description ?? null, url: e.concepturi ?? `https://www.wikidata.org/wiki/${e.id}` }));
    return data.length ? { status: "ok", data } : { status: "no_data", data: null };
  } catch { return { status: "failed", data: null }; }
}
