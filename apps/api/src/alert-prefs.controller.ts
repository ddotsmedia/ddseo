import { BadRequestException, Body, Controller, Get, Inject, Put, UseGuards } from "@nestjs/common";
import type pg from "pg";
import { AuthGuard, PG_POOL, UserId } from "./tenant.js";

const PHONE = /^\+[1-9][0-9]{7,14}$/;

/** Per-user alert settings: instant alerts (new critical issues, big rank or AI drops) and optional WhatsApp. The weekly digest switch lives in /api/account/prefs. Only the signed-in user's own row. */
@Controller("api/account/alerts")
@UseGuards(AuthGuard)
export class AlertPrefsController {
  constructor(@Inject(PG_POOL) private readonly pool: pg.Pool) {}
  private shape(r?: { instant_critical: boolean; instant_drops: boolean; whatsapp_number: string | null; whatsapp_on: boolean; push_on?: boolean }) {
    return { instantCritical: r?.instant_critical ?? true, instantDrops: r?.instant_drops ?? true, whatsappNumber: r?.whatsapp_number ?? "", whatsappOn: r?.whatsapp_on ?? false, pushOn: r?.push_on ?? true, whatsappAvailable: !!(process.env.WHATSAPP_TOKEN && process.env.WHATSAPP_PHONE_ID) };
  }
  @Get()
  async get(@UserId() userId: string) { return this.shape((await this.pool.query("SELECT instant_critical, instant_drops, whatsapp_number, whatsapp_on, push_on FROM alert_prefs WHERE user_id = $1", [userId])).rows[0]); }

  @Put()
  async put(@UserId() userId: string, @Body() body: { instantCritical?: boolean; instantDrops?: boolean; whatsappNumber?: string; whatsappOn?: boolean; pushOn?: boolean }) {
    for (const k of ["instantCritical", "instantDrops", "whatsappOn", "pushOn"] as const) if (body?.[k] !== undefined && typeof body[k] !== "boolean") throw new BadRequestException(`${k} must be true or false`);
    let num: string | null | undefined;
    if (body?.whatsappNumber !== undefined) {
      const n = String(body.whatsappNumber).replace(/[\s()-]/g, "");
      if (n && !PHONE.test(n)) throw new BadRequestException("Enter the WhatsApp number with country code, for example +971501234567.");
      num = n || null;
    }
    const r = (await this.pool.query(
      `INSERT INTO alert_prefs (user_id, instant_critical, instant_drops, whatsapp_number, whatsapp_on, push_on) VALUES ($1, coalesce($2, true), coalesce($3, true), $4, coalesce($5, false), coalesce($7, true))
       ON CONFLICT (user_id) DO UPDATE SET instant_critical = coalesce($2, alert_prefs.instant_critical), instant_drops = coalesce($3, alert_prefs.instant_drops),
         whatsapp_number = CASE WHEN $6::boolean THEN $4 ELSE alert_prefs.whatsapp_number END, whatsapp_on = coalesce($5, alert_prefs.whatsapp_on), push_on = coalesce($7, alert_prefs.push_on), updated_at = now()
       RETURNING instant_critical, instant_drops, whatsapp_number, whatsapp_on, push_on`, [userId, body?.instantCritical ?? null, body?.instantDrops ?? null, num ?? null, body?.whatsappOn ?? null, num !== undefined, body?.pushOn ?? null])).rows[0];
    if (r.whatsapp_on && !r.whatsapp_number) { await this.pool.query("UPDATE alert_prefs SET whatsapp_on = false WHERE user_id = $1", [userId]); r.whatsapp_on = false; }
    return this.shape(r);
  }
}
