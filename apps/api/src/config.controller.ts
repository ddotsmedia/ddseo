import { Controller, Get, Inject } from "@nestjs/common";
import type pg from "pg";
import { cached, getSettings } from "./admin.service.js";
import { PG_POOL } from "./tenant.js";

/** Public, read-only: only the values the site itself needs (announcement banner, maintenance, sign-up and free tools switches). No secrets. */
@Controller("api/site-config")
export class ConfigController {
  constructor(@Inject(PG_POOL) private readonly pool: pg.Pool) {}
  @Get()
  async get() {
    const s = await cached("site-config", 15_000, () => getSettings(this.pool));
    return { bannerEn: s.banner_en, bannerAr: s.banner_ar, maintenance: s.maintenance === true, signupOpen: s.signup_open !== false, freeToolsOpen: s.free_tools_open !== false, whatsappNumber: s.whatsapp_number || null };
  }
}
