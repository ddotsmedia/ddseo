import { BadRequestException, Body, Controller, Get, Inject, NotFoundException, Param, ParseUUIDPipe, Patch, Query, UseGuards } from "@nestjs/common";
import { withTenant } from "@ddseo/db";
import { RANK_TRACKER_VERSION, engineEnabled, SOV_METHODOLOGY, featureOwnership, positionBuckets, rankSubject, rankUrlChanges, shareOfVoice, type StoredItem } from "@ddseo/shared";
import type pg from "pg";
import { AuthGuard, PG_POOL, Roles, Tenant, TenantGuard, type TenantCtx } from "./tenant.js";
import { parseSetSettings, type SetSettings } from "./keywords.controller.js";

const WRITE = ["owner", "admin", "analyst"] as const;
interface SetRow { id: string; name: string; tags: string[]; country: string | null; city: string | null; devices: ("desktop" | "mobile")[]; engine: string; depth: number; schedule: string; youtube_channel: string | null }
type Point = { subject_id: string; status: string; at: string; rank: number | null; url: string | null };
const SET_COLS = "id, name, tags, country, city, devices, engine, depth, schedule, youtube_channel";

/** Rank tracker read model (plan 2Z K4): per keyword x device latest rank, change, history; position distribution; share of voice; SERP feature ownership; ranking-URL changes. All from stored checks; "not checked" and "failed" are never a rank. */
@Controller("api")
@UseGuards(AuthGuard, TenantGuard)
export class RankTrackerController {
  constructor(@Inject(PG_POOL) private readonly pool: pg.Pool) {}

  @Patch("projects/:projectId/keyword-sets/:setId")
  @Roles(...WRITE)
  async update(@Tenant() t: TenantCtx, @Param("projectId", ParseUUIDPipe) projectId: string, @Param("setId", ParseUUIDPipe) setId: string, @Body() body: SetSettings & { name?: string }) {
    const st = parseSetSettings(body);
    if (body?.name !== undefined) { if (typeof body.name !== "string" || !body.name.trim() || body.name.length > 120) throw new BadRequestException("name required (max 120 chars)"); st.name = body.name.trim(); }
    const cols = Object.keys(st);
    if (!cols.length) throw new BadRequestException("nothing to change");
    return withTenant(t.orgId, async (db) => {
      const r = await db.query(`UPDATE keyword_sets SET ${cols.map((c, i) => `${c} = $${i + 3}`).join(", ")} WHERE id = $1 AND project_id = $2 RETURNING id`, [setId, projectId, ...cols.map((c) => st[c])]);
      if (!r.rows[0]) throw new NotFoundException("keyword set not found");
      return { id: setId, updated: cols };
    }, this.pool);
  }

  @Get("projects/:projectId/rank-tracker")
  async overview(@Tenant() t: TenantCtx, @Param("projectId", ParseUUIDPipe) projectId: string, @Query("tag") tag?: string, @Query("set") setId?: string, @Query("device") device?: string, @Query("engine") engine?: string) {
    return withTenant(t.orgId, async (db) => {
      const project = (await db.query("SELECT root_url FROM projects WHERE id = $1", [projectId])).rows[0];
      if (!project) throw new NotFoundException("project not found");
      const own = new URL(project.root_url).hostname.replace(/^www\./, "");
      const marketCountry = ((await db.query("SELECT country FROM markets WHERE project_id = $1 ORDER BY country LIMIT 1", [projectId])).rows[0]?.country as string | undefined) ?? "AE";
      const allSets = (await db.query<SetRow>(`SELECT ${SET_COLS} FROM keyword_sets WHERE project_id = $1 ORDER BY name`, [projectId])).rows;
      const sets = allSets.filter((s) => (!tag || s.tags.includes(tag)) && (!setId || s.id === setId) && (!engine || s.engine === engine));
      const kws = sets.length ? (await db.query<{ keyword_set_id: string; text: string }>("SELECT keyword_set_id, text FROM keywords WHERE keyword_set_id = ANY($1::uuid[]) ORDER BY text", [sets.map((s) => s.id)])).rows : [];
      const rows = sets.flatMap((s) => s.devices.filter((d) => !device || d === device).flatMap((d) => kws.filter((k) => k.keyword_set_id === s.id).map((k) => {
        const country = s.country ?? marketCountry;
        return { set: s, device: d, keyword: k.text, country, subj: rankSubject({ text: k.text, engine: s.engine, device: d, country, city: s.city, marketCountry }) };
      })));
      const ids = [...new Set(rows.map((r) => r.subj.id))];
      const pts = ids.length ? (await db.query<Point>(
        `SELECT subject_id, status, observed_at AS at, (value->>'rank')::int AS rank, value->>'url' AS url FROM observations
          WHERE project_id = $1 AND subject_type IN ('keyword_rank','keyword_rank_variant') AND subject_id = ANY($2) AND observed_at > now() - interval '90 days' ORDER BY observed_at`, [projectId, ids])).rows : [];
      const latestItems = ids.length ? (await db.query<{ subject_id: string; items: StoredItem[] | null }>(
        `SELECT DISTINCT ON (subject_id) subject_id, value->'items' AS items FROM observations WHERE project_id = $1 AND subject_type IN ('keyword_rank','keyword_rank_variant') AND subject_id = ANY($2) AND status = 'ok' ORDER BY subject_id, observed_at DESC`, [projectId, ids])).rows : [];
      const itemsBy = new Map(latestItems.map((r) => [r.subject_id, r.items ?? []]));
      const bySubject = new Map<string, Point[]>();
      for (const p of pts) bySubject.set(p.subject_id, [...(bySubject.get(p.subject_id) ?? []), p]);
      const out = rows.map((r) => {
        const h = bySubject.get(r.subj.id) ?? [], last = h[h.length - 1], oks = h.filter((p) => p.status === "ok"), lastOk = oks[oks.length - 1], prevOk = oks[oks.length - 2];
        const ok = last?.status === "ok";
        return {
          setId: r.set.id, setName: r.set.name, tags: r.set.tags, engine: r.set.engine, device: r.device, country: r.country, city: r.set.city, keyword: r.keyword, subjectId: r.subj.id,
          status: last?.status ?? null, observedAt: last?.at ?? null, rank: ok ? last.rank : null, url: ok ? last.url : null,
          lastOkRank: lastOk ? lastOk.rank : undefined, lastOkAt: lastOk?.at ?? null,
          change: ok && prevOk && last.rank !== null && prevOk.rank !== null ? prevOk.rank - last.rank : null,   // positive = moved up
          spark: oks.slice(-30).map((p) => p.rank),
        };
      });
      const okLatest = out.filter((r) => r.status === "ok");
      const competitors = (await db.query("SELECT domain FROM competitors WHERE project_id = $1 ORDER BY domain", [projectId])).rows.map((r) => r.domain as string);
      const sovRows = okLatest.filter((r) => r.engine !== "youtube").map((r) => ({ keyword: r.keyword, items: itemsBy.get(r.subjectId) ?? [] }));
      const urlPts = rows.flatMap((r) => (bySubject.get(r.subj.id) ?? []).filter((p) => p.status === "ok").map((p) => ({ keyword: `${r.keyword} (${r.set.engine}/${r.device})`, at: String(p.at), url: p.url })));
      return {
        version: RANK_TRACKER_VERSION,
        sets: allSets.map((s) => ({ id: s.id, name: s.name, tags: s.tags, engine: s.engine, devices: s.devices, country: s.country, city: s.city, depth: s.depth, schedule: s.schedule, youtubeChannel: s.youtube_channel })),
        engines: ["google", "bing", "yahoo", "yandex", "baidu", "youtube"].map((id) => ({ id, enabled: engineEnabled(id) })),
        tags: [...new Set(allSets.flatMap((s) => s.tags))].sort(),
        rows: out,
        distribution: okLatest.length ? { infoClass: "observed", ...positionBuckets(okLatest.map((r) => r.rank)) } : null,
        shareOfVoice: { infoClass: "estimated", methodology: SOV_METHODOLOGY, own, rows: sovRows.length && competitors.length ? shareOfVoice(sovRows, own, competitors) : null },
        features: sovRows.length ? featureOwnership(sovRows, own) : null,
        urlChanges: rankUrlChanges(urlPts).slice(0, 50),
      };
    }, this.pool);
  }

  /** History of one tracked variant (last 90 days). rank null + status ok = not in the checked results; other statuses carry no rank and are never drawn as a position. */
  @Get("projects/:projectId/rank-tracker/history")
  async history(@Tenant() t: TenantCtx, @Param("projectId", ParseUUIDPipe) projectId: string, @Query("set", ParseUUIDPipe) setId: string, @Query("keyword") keyword: string, @Query("device") device = "desktop") {
    if (!keyword || keyword.length > 200 || (device !== "desktop" && device !== "mobile")) throw new BadRequestException("keyword and device required");
    return withTenant(t.orgId, async (db) => {
      const s = (await db.query<SetRow>(`SELECT ${SET_COLS} FROM keyword_sets WHERE id = $1 AND project_id = $2`, [setId, projectId])).rows[0];
      if (!s) throw new NotFoundException("keyword set not found");
      const marketCountry = ((await db.query("SELECT country FROM markets WHERE project_id = $1 ORDER BY country LIMIT 1", [projectId])).rows[0]?.country as string | undefined) ?? "AE";
      const subj = rankSubject({ text: keyword, engine: s.engine, device, country: s.country ?? marketCountry, city: s.city, marketCountry });
      const rows = (await db.query<Point>("SELECT subject_id, status, observed_at AS at, (value->>'rank')::int AS rank, value->>'url' AS url FROM observations WHERE project_id = $1 AND subject_type = $2 AND subject_id = $3 AND observed_at > now() - interval '90 days' ORDER BY observed_at", [projectId, subj.type, subj.id])).rows;
      return { infoClass: "observed", keyword, engine: s.engine, device, series: rows.map((r) => ({ at: r.at, status: r.status, rank: r.status === "ok" ? r.rank : null, url: r.status === "ok" ? r.url : null })) };
    }, this.pool);
  }
}
