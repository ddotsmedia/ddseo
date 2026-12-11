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
import type { KeywordIntel } from "@ddseo/providers";
import { RankTrackerController } from "./rank-tracker.controller.js";
import { KeywordMapController } from "./keyword-map.controller.js";
import { VisibilityController } from "./visibility.controller.js";
import { KEYWORD_INTEL, KeywordIntelController, keywordIntelFromEnv } from "./keyword-intel.controller.js";
import { BACKLINKS, BacklinksController, backlinksFromEnv, type BacklinksFn } from "./backlinks.controller.js";
import { BullTaskQueue, TASK_QUEUE, type TaskQueue } from "./queue.js";
import { RenderController } from "./render.controller.js";
import { MerchantController } from "./merchant.controller.js";
import { DashboardController } from "./dashboard.controller.js";
import { LocalController, REVIEWS, reviewsFromEnv, type ReviewsFn } from "./local.controller.js";
import { ExperimentsController } from "./experiments.controller.js";
import { ChangesController } from "./changes.controller.js";
import { DeliveryController } from "./delivery.controller.js";
import { WP_DEPS, WordPressController, type WpDeps } from "./wordpress.controller.js";
import { LOG_RESOLVER, LogsController, systemResolver } from "./logs.controller.js";
import type { Resolver } from "@ddseo/shared";
import { MENTIONS, MentionsController, mentionsFromEnv, type MentionsFn } from "./mentions.controller.js";
import { IntelController, PROFILE_GUARD, type ProfileDeps } from "./intel.controller.js";
import { AI_VOLUME, ResearchController, aiVolumeFromEnv, type AiVolumeFn } from "./research.controller.js";
import { SUMMARY_LLM, anthropicLlm, type SummaryLlm } from "./llm.js";
import { LicenceController } from "./licence.controller.js";
import { AdminGuard } from "./admin.guard.js";
import { AdminController } from "./admin.controller.js";
import { AdminTodayController, AdminSearchUpdatesController } from "./admin-today.controller.js";
import { ConfigController } from "./config.controller.js";
import { BullQueueAdmin, QUEUE_ADMIN, type QueueAdmin } from "./admin-queues.js";
import { AccountController } from "./account.controller.js";
import { EasyController, PrefsController, SharedReportController } from "./easy.controller.js";
import { PlanController } from "./plan.controller.js";
import { TeamController } from "./team.controller.js";
import { AgencyController } from "./agency.controller.js";
import { AlertPrefsController } from "./alert-prefs.controller.js";
import { GrowthController } from "./growth.controller.js";
import { C4aController } from "./c4a.controller.js";
import { AiSearchController } from "./ai-search.controller.js";
import { SearchConsoleController } from "./search-console.controller.js";
import { PUBLIC_DEPS, PublicController, type PublicDeps } from "./public.controller.js";
import { PublicSiteController } from "./public-site.controller.js";
import { MonitorController } from "./monitor.controller.js";
import { IntegrationsController, PushController } from "./integrations.controller.js";
import { ApiKeyGuard, PublicApiController } from "./publicapi.controller.js";
import { BoardController } from "./board.controller.js";
import { P2ToolsController } from "./p2tools.controller.js";
import { ReferralController } from "./referral.controller.js";
import { P2_DEPS, type P2Deps } from "./p2deps.js";
import { AI_QUEUE, BullAiQueue, type AiQueue } from "./queue.js";
import { BullRankQueue, RANK_QUEUE, type RankQueue } from "./queue.js";
import { IMPORT_MAX_BYTES } from "./keyword-import.js";

@Module({})
class AppModule {
  static forPool(pool: pg.Pool, auth: Auth, queue: CrawlQueue, google: GoogleDeps, collectQueue: CollectQueue, rankQueue: RankQueue, aiQueue: AiQueue, publicDeps: PublicDeps, summaryLlm: SummaryLlm, aiVolume: AiVolumeFn, backlinks: BacklinksFn, profile: ProfileDeps, mentions: MentionsFn, resolver: Resolver, tasks: TaskQueue, wp: WpDeps, reviews: ReviewsFn, queueAdmin: QueueAdmin, p2: P2Deps, kwIntel: KeywordIntel): DynamicModule {
    return {
      module: AppModule,
      controllers: [HealthController, SearchConsoleController, OrgsController, ProjectsController, WorkController, ConnectorsController, OverviewController, SetupController, KeywordsController, InsightsController, GeoController, BrandController, AdminController, AdminTodayController, LicenceController, ConfigController, AccountController, PublicController, PublicSiteController, KpiController, RefreshController, ReportController, AiActionsController, ResearchController, BacklinksController, IntelController, MentionsController, LogsController, RenderController, MerchantController, WordPressController, ChangesController, DeliveryController, ExperimentsController, LocalController, DashboardController, EasyController, SharedReportController, PrefsController, PlanController, TeamController, AgencyController, AlertPrefsController, GrowthController, AdminSearchUpdatesController, MonitorController, IntegrationsController, PushController, PublicApiController, BoardController, P2ToolsController, ReferralController, KeywordIntelController, RankTrackerController, KeywordMapController, VisibilityController, C4aController, AiSearchController],
      providers: [{ provide: KEYWORD_INTEL, useValue: kwIntel }, { provide: P2_DEPS, useValue: p2 }, { provide: QUEUE_ADMIN, useValue: queueAdmin }, { provide: REVIEWS, useValue: reviews }, { provide: WP_DEPS, useValue: wp }, { provide: TASK_QUEUE, useValue: tasks }, { provide: LOG_RESOLVER, useValue: resolver }, { provide: MENTIONS, useValue: mentions }, { provide: PROFILE_GUARD, useValue: profile }, { provide: BACKLINKS, useValue: backlinks }, { provide: AI_VOLUME, useValue: aiVolume }, { provide: SUMMARY_LLM, useValue: summaryLlm }, { provide: PG_POOL, useValue: pool }, { provide: AUTH, useValue: auth }, { provide: CRAWL_QUEUE, useValue: queue }, { provide: GOOGLE, useValue: google }, { provide: COLLECT_QUEUE, useValue: collectQueue }, { provide: RANK_QUEUE, useValue: rankQueue }, { provide: AI_QUEUE, useValue: aiQueue }, { provide: PUBLIC_DEPS, useValue: publicDeps }, AuthGuard, TenantGuard, AdminGuard, ApiKeyGuard],
    };
  }
}

/** Better Auth owns /api/auth/*; it must see the raw body, so mount it before express.json(). */
export async function createApp(pool: pg.Pool, opts: { queue?: CrawlQueue; google?: GoogleDeps; collectQueue?: CollectQueue; rankQueue?: RankQueue; aiQueue?: AiQueue; publicDeps?: PublicDeps; summaryLlm?: SummaryLlm; aiVolume?: AiVolumeFn; backlinks?: BacklinksFn; profile?: ProfileDeps; mentions?: MentionsFn; resolver?: Resolver; taskQueue?: TaskQueue; wp?: WpDeps; reviews?: ReviewsFn; queueAdmin?: QueueAdmin; p2?: P2Deps; keywordIntel?: KeywordIntel } = {}): Promise<NestExpressApplication> {
  const auth = createAuth(pool);
  const app = await NestFactory.create<NestExpressApplication>(AppModule.forPool(pool, auth, opts.queue ?? new BullCrawlQueue(), opts.google ?? defaultGoogleDeps(), opts.collectQueue ?? new BullCollectQueue(), opts.rankQueue ?? new BullRankQueue(), opts.aiQueue ?? new BullAiQueue(), opts.publicDeps ?? {}, opts.summaryLlm ?? anthropicLlm(), opts.aiVolume === undefined ? aiVolumeFromEnv() : opts.aiVolume, opts.backlinks === undefined ? backlinksFromEnv() : opts.backlinks, opts.profile ?? {}, opts.mentions === undefined ? mentionsFromEnv() : opts.mentions, opts.resolver ?? systemResolver, opts.taskQueue ?? new BullTaskQueue(), opts.wp ?? {}, opts.reviews === undefined ? reviewsFromEnv() : opts.reviews, opts.queueAdmin ?? new BullQueueAdmin(), opts.p2 ?? {}, opts.keywordIntel ?? keywordIntelFromEnv()), { bodyParser: false, logger: ["error", "warn"] });
  app.use("/api/auth", toNodeHandler(auth));
  app.use("/api/projects/:projectId/logs", express.text({ type: "text/*", limit: "8mb" }));   // access logs are plain text
  app.use("/api/projects/:projectId/keywords/import", express.text({ type: "text/csv", limit: IMPORT_MAX_BYTES }));   // CSV keyword import, 2 MB
  app.use(express.json({ limit: "256kb" }));
  return app;
}
