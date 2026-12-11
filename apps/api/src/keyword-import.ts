/** CSV keyword import parser. Header keyword,volume,difficulty,cpc (all four required); RFC 4180 quotes; UTF-8 with optional BOM. */
export const IMPORT_MAX_BYTES = 2 * 1024 * 1024;
export const IMPORT_MAX_ROWS = 5000;
const COLS = ["keyword", "volume", "difficulty", "cpc"] as const;
const FORMULA = /^[=+\-@\t\r]/;   // text cells only: a leading minus on a number column is a sign, not a formula
const MAX_INT = 2147483647;

export type SkipReason = "missing_keyword" | "formula" | "keyword_too_long" | "bad_number" | "out_of_range" | "duplicate" | "extra_columns";
export interface ParsedRow { keyword: string; volume: number | null; difficulty: number | null; cpc: number | null; status: "ok" | "no_data" }
export interface ParseResult { rows: ParsedRow[]; skipped: { row: number; reason: SkipReason; keyword?: string }[]; dataRows: number }
export class KeywordCsvError extends Error {}

/** Splits CSV text into records (quotes, doubled quotes, CRLF or LF, embedded newlines). Blank records are dropped. */
export function csvRecords(text: string): string[][] {
  const s = text.replace(/^﻿/, "");
  const out: string[][] = [];
  let row: string[] = [], cell = "", quoted = false;
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (quoted) {
      if (c !== '"') cell += c;
      else if (s[i + 1] === '"') { cell += '"'; i++; }
      else quoted = false;
    } else if (c === '"') quoted = true;
    else if (c === ",") { row.push(cell); cell = ""; }
    else if (c === "\n" || c === "\r") {
      if (c === "\r" && s[i + 1] === "\n") i++;
      row.push(cell); out.push(row); row = []; cell = "";
    } else cell += c;
  }
  if (cell || row.length) { row.push(cell); out.push(row); }
  return out.filter((r) => r.some((x) => x.trim() !== ""));
}

type Num = { v: number | null } | { err: "bad_number" | "out_of_range" };
/** Empty cell = null (never 0). Integers for volume and difficulty, decimals for cpc. */
function num(raw: string, int: boolean, max: number): Num {
  const s = raw.trim();
  if (!s) return { v: null };
  if (!(int ? /^-?\d+$/ : /^-?\d+(\.\d+)?$/).test(s)) return { err: "bad_number" };
  const n = Number(s);
  if (n < 0 || n > max) return { err: "out_of_range" };
  return { v: n };
}

export function parseKeywordCsv(text: string): ParseResult {
  if (text.includes("\u0000")) throw new KeywordCsvError("the file is not a text CSV");
  const recs = csvRecords(text);
  if (!recs.length) throw new KeywordCsvError("the file is empty");
  const head = (recs[0] ?? []).map((h) => h.replace(/^﻿/, "").trim().toLowerCase());
  const missing = COLS.filter((c) => !head.includes(c));
  if (missing.length) throw new KeywordCsvError(`missing column(s): ${missing.join(", ")}. The header must be keyword,volume,difficulty,cpc`);
  const data = recs.slice(1);
  if (!data.length) throw new KeywordCsvError("the file has a header but no keyword rows");
  if (data.length > IMPORT_MAX_ROWS) throw new KeywordCsvError(`at most ${IMPORT_MAX_ROWS.toLocaleString("en-US")} rows per file`);
  const at = Object.fromEntries(COLS.map((c) => [c, head.indexOf(c)])) as Record<(typeof COLS)[number], number>;
  const rows: ParsedRow[] = [], skipped: ParseResult["skipped"] = [], seen = new Set<string>();
  data.forEach((cells, n) => {
    const row = n + 2;   // the header is row 1
    const skip = (reason: SkipReason, keyword?: string) => { skipped.push({ row, reason, ...(keyword ? { keyword } : {}) }); };
    if (cells.slice(head.length).some((x) => x.trim())) return skip("extra_columns");
    const raw = cells[at.keyword] ?? "";
    if (!raw.trim()) return skip("missing_keyword");
    if (FORMULA.test(raw.trimStart())) return skip("formula");
    const kw = raw.normalize("NFC").replace(/\s+/g, " ").trim();
    if (kw.length > 200) return skip("keyword_too_long");
    const vol = num(cells[at.volume] ?? "", true, MAX_INT), dif = num(cells[at.difficulty] ?? "", true, 100), cpc = num(cells[at.cpc] ?? "", false, 1e6);
    for (const r of [vol, dif, cpc]) if ("err" in r) return skip(r.err, kw);
    const key = kw.toLowerCase();
    if (seen.has(key)) return skip("duplicate", kw);
    seen.add(key);
    const volume = (vol as { v: number | null }).v, difficulty = (dif as { v: number | null }).v, cpcV = (cpc as { v: number | null }).v;
    rows.push({ keyword: kw, volume, difficulty, cpc: cpcV, status: volume === null && difficulty === null && cpcV === null ? "no_data" : "ok" });
  });
  return { rows, skipped, dataRows: data.length };
}
