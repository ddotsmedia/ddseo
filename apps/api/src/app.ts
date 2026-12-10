import "reflect-metadata";
import { Module, type DynamicModule } from "@nestjs/common";
import { NestFactory } from "@nestjs/core";
import type { NestExpressApplication } from "@nestjs/platform-express";
import { toNodeHandler } from "better-auth/node";
import express from "express";
import type pg from "pg";
import { createAuth, type Auth } from "./auth.js";
import { ConnectorsController, GOOGLE, defaultGoogleDeps, type GoogleDeps } from "./connectors.controller.js";
import { HealthController, OrgsController, ProjectsController } from "./controllers.js";
import { BullCollectQueue, BullCrawlQueue, COLLECT_QUEUE, CRAWL_QUEUE, type CollectQueue, type CrawlQueue } from "./queue.js";
import { AUTH, AuthGuard, PG_POOL, TenantGuard } from "./tenant.js";
import { WorkController } from "./work.controller.js";
import { OverviewController } from "./overview.controller.js";
import { SetupController } from "./setup.controller.js";
import { KeywordsController } from "./keywords.controller.js";
import { InsightsController } from "./insights.controller.js";
import { GeoController } from "./geo.controller.js";
import { BrandController } from "./brand.controller.js";
import { KpiController } from "./kpi.controller.js";
import { RefreshController } from "./refresh.controller.js";
import { ReportController } from "./report.controller.js";
import { AiActionsController } from "./aiactions.controller.js";
import { BACKLINKS, BacklinksController, backlinksFromEnv, type BacklinksFn } from "./backlinks.controller.js";
import { AI_VOLUME, ResearchController, aiVolumeFromEnv, type AiVolumeFn } from "./research.controller.js";
import { SUMMARY_LLM, anthropicLlm, type SummaryLlm } from "./llm.js";
import { AdminGuard, LicenceController } from "./licence.controller.js";
import { PUBLIC_DEPS, PublicController, type PublicDeps } from "./public.controller.js";
import { AI_QUEUE, BullAiQueue, type AiQueue } from "./queue.js";
import { BullRankQueue, RANK_QUEUE, type RankQueue } from "./queue.js";

@Module({})
class AppModule {
  static forPool(pool: pg.Pool, auth: Auth, queue: CrawlQueue, google: GoogleDeps, collectQueue: CollectQueue, rankQueue: RankQueue, aiQueue: AiQueue, publicDeps: PublicDeps, summaryLlm: SummaryLlm, aiVolume: AiVolumeFn, backlinks: BacklinksFn): DynamicModule {
    return {
      module: AppModule,
      controllers: [HealthController, OrgsController, ProjectsController, WorkController, ConnectorsController, OverviewController, SetupController, KeywordsController, InsightsController, GeoController, BrandController, LicenceController, PublicController, KpiController, RefreshController, ReportController, AiActionsController, ResearchController, BacklinksController],
      providers: [{ provide: BACKLINKS, useValue: backlinks }, { provide: AI_VOLUME, useValue: aiVolume }, { provide: SUMMARY_LLM, useValue: summaryLlm }, { provide: PG_POOL, useValue: pool }, { provide: AUTH, useValue: auth }, { provide: CRAWL_QUEUE, useValue: queue }, { provide: GOOGLE, useValue: google }, { provide: COLLECT_QUEUE, useValue: collectQueue }, { provide: RANK_QUEUE, useValue: rankQueue }, { provide: AI_QUEUE, useValue: aiQueue }, { provide: PUBLIC_DEPS, useValue: publicDeps }, AuthGuard, TenantGuard, AdminGuard],
    };
  }
}

/** Better Auth owns /api/auth/*; it must see the raw body, so mount it before express.json(). */
export async function createApp(pool: pg.Pool, opts: { queue?: CrawlQueue; google?: GoogleDeps; collectQueue?: CollectQueue; rankQueue?: RankQueue; aiQueue?: AiQueue; publicDeps?: PublicDeps; summaryLlm?: SummaryLlm; aiVolume?: AiVolumeFn; backlinks?: BacklinksFn } = {}): Promise<NestExpressApplication> {
  const auth = createAuth(pool);
  const app = await NestFactory.create<NestExpressApplication>(AppModule.forPool(pool, auth, opts.queue ?? new BullCrawlQueue(), opts.google ?? defaultGoogleDeps(), opts.collectQueue ?? new BullCollectQueue(), opts.rankQueue ?? new BullRankQueue(), opts.aiQueue ?? new BullAiQueue(), opts.publicDeps ?? {}, opts.summaryLlm ?? anthropicLlm(), opts.aiVolume === undefined ? aiVolumeFromEnv() : opts.aiVolume, opts.backlinks === undefined ? backlinksFromEnv() : opts.backlinks), { bodyParser: false, logger: ["error", "warn"] });
  app.use("/api/auth", toNodeHandler(auth));
  app.use(express.json({ limit: "256kb" }));
  return app;
}
