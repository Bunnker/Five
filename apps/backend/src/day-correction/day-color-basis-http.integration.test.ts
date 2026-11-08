import "reflect-metadata";
import { readFileSync } from "node:fs";
import { mkdtemp, rm, writeFile, readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { resolve } from "node:path";
import type { components } from "@five/api-contract";
import { isOutfitSchema } from "@five/api-contract/outfit-library";
import { Module } from "@nestjs/common";
import { APP_FILTER, NestFactory } from "@nestjs/core";
import { FastifyAdapter, type NestFastifyApplication } from "@nestjs/platform-fastify";
import { Pool } from "pg";
import sharp from "sharp";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { HmacSecretDigester } from "../admin-auth/admin-auth.crypto";
import type { AdminAuthService, SessionPrincipal } from "../admin-auth/admin-auth.service";
import { AdminDayColorBasisController } from "../admin-http/admin-day-color-basis.controller";
import { AdminDayCorrectionController } from "../admin-http/admin-day-correction.controller";
import { AdminOutfitLibraryController } from "../admin-http/admin-outfit-library.controller";
import { AdminHttpExceptionFilter } from "../admin-http/admin-http-exception.filter";
import {
  ADMIN_OPERATIONS_SERVICE,
  DAY_COLOR_BASIS_STORE,
  DAY_CORRECTION_WORKFLOW,
  OUTFIT_LIBRARY_SERVICE,
} from "../admin-http/admin-http.providers";
import { installAdminRequestProtection } from "../admin-http/admin-request-protection";
import { AdminOperationsService } from "../admin-operations/admin-operations.service";
import { AdminOperationsDateResolver } from "../admin-operations/admin-operations-date.resolver";
import { PostgresAdminOperationsStore } from "../admin-operations/postgres-admin-operations.store";
import { CalendarRuleEngine } from "../calendar/calendar-rule-engine";
import { ContentLifecycleService } from "../content-lifecycle/content-lifecycle.service";
import { PostgresContentLifecycleStore } from "../content-lifecycle/postgres-content-lifecycle.store";
import { ContentReleaseService } from "../content-release/content-release.service";
import { PostgresContentReleaseStore } from "../content-release/postgres-content-release.store";
import { StructuredDailyContentGenerator } from "../content-production/structured-daily-content.generator";
import { DailyImageCandidateUploader } from "../content-production/daily-image-candidate.uploader";
import type { ImageGenerator } from "../content-production/openai-image.generator";
import { DailyImageAssetService } from "../daily-images/daily-image-asset.service";
import { LocalBinaryImageAssetStore } from "../daily-images/local-binary-image-asset.store";
import { OutfitLibraryService } from "../outfit-library/outfit-library.service";
import { OutfitLibraryCursor } from "../outfit-library/outfit-library.tokens";
import { PostgresOutfitLibraryStore } from "../outfit-library/postgres-outfit-library.store";
import { PostgresOutfitGenerationCheckpoints } from "../outfit-library/postgres-outfit-generation-checkpoints";
import { PublicContentContextResolver } from "../public-content/public-content-context-resolver";
import { RequestContextResolver } from "../request-context/request-context-resolver";
import { PostgresPublishedContentReader } from "../today/postgres-published-content.reader";
import { TodayCachePolicy } from "../today/today-cache-policy";
import { TodayContentService } from "../today/today-content.service";
import { TODAY_CONTENT_READER, TodayController } from "../today/today.controller";
import { DayCorrectionWorkflow } from "./day-correction.workflow";
import { ExistingContentDayCorrectionPort } from "./existing-content-day-correction.port";
import { DayCorrectionImageWorker } from "./day-correction-image.worker";
import { PostgresDayCorrectionStore } from "./postgres-day-correction.store";
import { PostgresDayCorrectionImageJobStore } from "./postgres-day-correction-image-job.store";
import { PostgresDayColorBasisStore } from "./postgres-day-color-basis.store";

const databaseUrl = process.env.FIVE_COLOR_BASIS_HTTP_TEST_DATABASE_URL;
const describeDatabase = databaseUrl === undefined ? describe.skip : describe;
const instant = new Date("2026-09-18T06:00:00.000Z");
const clock = { now: () => new Date(instant) };
const resolver = new RequestContextResolver(clock);
const principal: SessionPrincipal = {
  accountId: "basis-http-operator",
  username: "operator",
  credentialRevision: 1,
  csrfToken: "c".repeat(43),
  sessionTokenDigest: Buffer.alloc(32, 2),
  issuedAt: instant,
  idleExpiresAt: new Date("2026-09-18T07:00:00Z"),
  absoluteExpiresAt: new Date("2026-09-19T06:00:00Z"),
};
const authentication = {
  authenticateSession: vi.fn(async () => principal),
  preflight: vi.fn(),
  recordCsrfRejected: vi.fn(async () => undefined),
} as unknown as AdminAuthService;
const headers = {
  cookie: `five_admin_session=${"s".repeat(43)}`,
  origin: "http://127.0.0.1:3000",
  "x-csrf-token": principal.csrfToken,
};
const writeHeaders = (key: string, etag?: string) => ({
  ...headers,
  "idempotency-key": key,
  ...(etag ? { "if-match": etag } : {}),
});
const path = "/admin/api/v1/day-corrections/basis-http-correction";
let providers: {
  basis: PostgresDayColorBasisStore;
  library: OutfitLibraryService;
  workflow: DayCorrectionWorkflow;
  operations: AdminOperationsService;
  today: TodayContentService;
};
@Module({
  controllers: [
    AdminDayColorBasisController,
    AdminOutfitLibraryController,
    AdminDayCorrectionController,
    TodayController,
  ],
  providers: [
    { provide: DAY_COLOR_BASIS_STORE, useFactory: () => providers.basis },
    { provide: OUTFIT_LIBRARY_SERVICE, useFactory: () => providers.library },
    { provide: DAY_CORRECTION_WORKFLOW, useFactory: () => providers.workflow },
    { provide: ADMIN_OPERATIONS_SERVICE, useFactory: () => providers.operations },
    { provide: TODAY_CONTENT_READER, useFactory: () => providers.today },
    { provide: RequestContextResolver, useValue: resolver },
    { provide: APP_FILTER, useClass: AdminHttpExceptionFilter },
  ],
})
class ColorBasisHttpModule {}

describeDatabase("manual color basis through HTTP, generation, preview and publication", () => {
  let pool: Pool;
  let app: NestFastifyApplication;
  let directory: string;
  let worker: DayCorrectionImageWorker;
  let generate: ReturnType<typeof vi.fn<ImageGenerator["generate"]>>;
  let lifecycle: ContentLifecycleService;
  let lifecycleStore: PostgresContentLifecycleStore;
  let templateVersion: string;
  let publishedVersion: string;
  const example: Record<string, unknown> = {
    description:
      "Synthetic HTTP/PostgreSQL flow fixture; no real operator, image provider or rights claim.",
  };
  const plans = new Map<string, components["schemas"]["OutfitPlan"]>();
  const original = new StructuredDailyContentGenerator().generate("2026-09-18");

  beforeAll(async () => {
    if (!new URL(databaseUrl!).pathname.startsWith("/five_color_basis_test_"))
      throw new Error("Manual-basis HTTP tests require a disposable database");
    const { runner } = await import("node-pg-migrate");
    await runner({
      databaseUrl: databaseUrl!,
      dir: resolve(process.cwd(), "migrations"),
      direction: "up",
      migrationsTable: "pgmigrations",
      log: () => undefined,
    });
    pool = new Pool({ connectionString: databaseUrl, max: 8 });
    lifecycleStore = new PostgresContentLifecycleStore(pool);
    lifecycle = new ContentLifecycleService(lifecycleStore, clock);
    const releaseStore = new PostgresContentReleaseStore(pool);
    const release = new ContentReleaseService(releaseStore, clock);
    const dates = new AdminOperationsDateResolver(resolver);
    const digester = new HmacSecretDigester(Buffer.alloc(32, 9));
    providers = {
      basis: new PostgresDayColorBasisStore(pool),
      library: new OutfitLibraryService(
        new PostgresOutfitLibraryStore(
          pool,
          new OutfitLibraryCursor((payload) => digester.digest("outfit-library-cursor", payload)),
          () => true,
        ),
      ),
      workflow: new DayCorrectionWorkflow(
        new PostgresDayCorrectionStore(pool),
        new ExistingContentDayCorrectionPort(lifecycle, release, releaseStore, lifecycleStore),
        resolver,
        clock,
      ),
      operations: new AdminOperationsService(
        new PostgresAdminOperationsStore(pool, dates),
        dates,
        new CalendarRuleEngine(),
      ),
      today: new TodayContentService(
        resolver,
        new PublicContentContextResolver(),
        new PostgresPublishedContentReader(pool),
        new TodayCachePolicy(),
      ),
    };
    await pool.query("INSERT INTO content_lifecycle_days(fortune_date) VALUES('2026-09-18')");
    for (const draftId of ["basis-http-source", "basis-http-draft"])
      await pool.query(
        "INSERT INTO content_drafts(draft_id,fortune_date,draft_revision,modules,created_at,updated_at) VALUES($1,'2026-09-18',1,$2::jsonb,$3,$3)",
        [draftId, JSON.stringify(original), instant],
      );
    await pool.query(
      `INSERT INTO day_corrections(correction_id,draft_id,source_draft_id,fortune_date,baseline_lifecycle_revision,correction_revision,status,created_at,updated_at)
      VALUES('basis-http-correction','basis-http-draft','basis-http-source','2026-09-18',0,1,'open',$1,$1)`,
      [instant],
    );
    directory = await mkdtemp(resolve(tmpdir(), "five-color-basis-http-"));
    let count = 0;
    generate = vi.fn<ImageGenerator["generate"]>(async () => ({
      bytes: await sharp({
        create: {
          width: 800,
          height: 1000,
          channels: 3,
          background: { r: 160 + ++count, g: 60, b: 100 },
        },
      })
        .png()
        .toBuffer(),
      declaredMediaType: "image/png",
      model: "fixture-image-provider",
      reproductionReference: `basis-http-fixture-${count}`,
    }));
    const assets = new DailyImageAssetService(
      lifecycleStore,
      new LocalBinaryImageAssetStore(directory),
      clock,
      undefined,
      "https://assets.example.test/daily-images/",
    );
    worker = new DayCorrectionImageWorker(
      new PostgresDayCorrectionImageJobStore(pool),
      { generate },
      new DailyImageCandidateUploader(assets, clock),
      clock,
      new PostgresOutfitGenerationCheckpoints(pool),
    );
    app = await NestFactory.create<NestFastifyApplication>(
      ColorBasisHttpModule,
      new FastifyAdapter(),
      { logger: false },
    );
    installAdminRequestProtection(
      app.getHttpAdapter().getInstance(),
      authentication,
      new Set([headers.origin]),
    );
    await app.init();
    const fixtures = JSON.parse(
      readFileSync(resolve(process.cwd(), "../../docs/api/examples/outfit-library.json"), "utf8"),
    );
    const template = await app.inject({
      method: "POST",
      url: "/admin/api/v1/outfit-templates",
      headers: writeHeaders("basis-http-template-create"),
      payload: fixtures.templateCreate.example.value,
    });
    expect(template.statusCode, template.body).toBe(201);
    const frozen = await app.inject({
      method: "POST",
      url: `/admin/api/v1/outfit-templates/${template.json().templateId}/versions`,
      headers: writeHeaders("basis-http-template-freeze", String(template.headers.etag)),
      payload: { enabled: true, reason: "测试模板" },
    });
    expect(frozen.statusCode, frozen.body).toBe(200);
    templateVersion = frozen.json().selectedVersion.templateVersion;
    for (const [kind, colors] of [
      ["mono", ["red", "orange"]],
      ["dual", ["red", "green"]],
    ] as const) {
      let selectedTemplateVersion = templateVersion;
      const templateDefinition = structuredClone(fixtures.templateCreate.example.value.definition);
      if (kind === "mono") {
        templateDefinition.name = "连衣裙与手提包";
        templateDefinition.familyId = "dress_bag";
        templateDefinition.tip = "连衣裙保留活动量，手提包简洁点缀。";
        templateDefinition.alternatives = [
          { replaceCategory: "dress", description: "可换相同颜色的宽松连衣裙。" },
        ];
        templateDefinition.parts[0] = {
          ...templateDefinition.parts[0],
          partId: "dress",
          category: "dress",
          itemName: "宽松连衣裙",
          length: "及踝",
        };
        templateDefinition.parts[1] = {
          ...templateDefinition.parts[1],
          partId: "bag",
          category: "bag",
          layer: "accessory",
          itemName: "日常手提包",
          silhouette: "小方包",
          material: "织物",
          length: "小号",
          wearingMethod: "手提",
        };
        const created = await app.inject({
          method: "POST",
          url: "/admin/api/v1/outfit-templates",
          headers: writeHeaders("basis-http-create-dress"),
          payload: { definition: templateDefinition, reason: "使用不同穿法" },
        });
        expect(created.statusCode, created.body).toBe(201);
        const enabled = await app.inject({
          method: "POST",
          url: `/admin/api/v1/outfit-templates/${created.json().templateId}/versions`,
          headers: writeHeaders("basis-http-freeze-dress", String(created.headers.etag)),
          payload: { enabled: true, reason: "启用连衣裙方案" },
        });
        expect(enabled.statusCode, enabled.body).toBe(200);
        selectedTemplateVersion = enabled.json().selectedVersion.templateVersion;
      }
      const definition = structuredClone(fixtures.plan.example.value.definition);
      definition.familyId = templateDefinition.familyId;
      definition.tip = templateDefinition.tip;
      definition.alternatives = templateDefinition.alternatives;
      definition.parts = templateDefinition.parts.map(
        (part: components["schemas"]["OutfitTemplatePart"], index: number) => {
          const { colorRole, ...physical } = part;
          return { ...physical, colors: [{ role: colorRole, colorCode: colors[index] }] };
        },
      );
      definition.name = `人工木日${kind}方案`;
      definition.formulaKind = kind;
      definition.parts[0].colors[0].colorCode = colors[0];
      definition.parts[1].colors[0].colorCode = colors[1];
      const response = await app.inject({
        method: "POST",
        url: "/admin/api/v1/outfit-plans",
        headers: writeHeaders(`basis-http-plan-create-${kind}`),
        payload: {
          templateVersion: selectedTemplateVersion,
          definition,
          reason: "保存测试配色方案",
        },
      });
      expect(response.statusCode, response.body).toBe(201);
      const plan: unknown = response.json();
      if (!isOutfitSchema("OutfitPlan", plan)) throw new Error("Invalid plan response");
      plans.set(kind, plan);
    }
  }, 20000);
  afterAll(async () => {
    await app?.close();
    await pool?.end();
    if (directory) await rm(directory, { recursive: true, force: true });
  });

  it("reads calendar and workbench editing summaries without creating drafts or renewing ownership", async () => {
    const rows = () =>
      pool.query(
        "SELECT correction_id,correction_revision,updated_at FROM day_corrections ORDER BY correction_id",
      );
    const before = (await rows()).rows;
    const count = await pool.query("SELECT count(*)::int AS count FROM content_drafts");
    const initialTime = instant.getTime();
    instant.setTime(initialTime + 1000);
    try {
      const month = await providers.operations.calendar("2026-09");
      expect(month.items).toHaveLength(42);
      const day = month.items.find((item) => item.fortuneDate === "2026-09-18")!;
      expect(day.colorBasis).toBeUndefined();
      expect(day.pendingCorrection).toMatchObject({
        correctionId: "basis-http-correction",
        canContinueEditing: true,
        colorBasis: { mode: "automatic", element: "earth", elementLabel: "土" },
      });
      const overview = await providers.operations.overview();
      expect(overview.current.pendingCorrection).toEqual(day.pendingCorrection);
      expect(
        (await providers.operations.dayDetail("2026-09-18")).summary.pendingCorrection,
      ).toEqual(day.pendingCorrection);
      expect((await rows()).rows).toEqual(before);
      expect((await pool.query("SELECT count(*)::int AS count FROM content_drafts")).rows).toEqual(
        count.rows,
      );
    } finally {
      instant.setTime(initialTime);
    }
  });

  it("enforces session, CSRF and version requirements before accepting the command", async () => {
    const payload = { mode: "manual", element: "wood", reason: "内部配色决定请勿公开" };
    expect(
      (
        await app.inject({
          method: "PUT",
          url: `${path}/color-basis`,
          headers: { origin: headers.origin },
          payload,
        })
      ).statusCode,
    ).toBe(401);
    expect(
      (
        await app.inject({
          method: "PUT",
          url: `${path}/color-basis`,
          headers: { cookie: headers.cookie, origin: headers.origin },
          payload,
        })
      ).statusCode,
    ).toBe(403);
    expect(
      (
        await app.inject({
          method: "PUT",
          url: `${path}/color-basis`,
          headers: writeHeaders("basis-http-no-revision"),
          payload,
        })
      ).statusCode,
    ).toBe(428);
    expect(generate).not.toHaveBeenCalled();
  });

  it("saves and replays the real command, returns a coherent read, and selects candidates by its new basis", async () => {
    expect(original.calendar_algorithm?.calendar.dayElement).toBe("earth");
    const read = await app.inject({ method: "GET", url: path, headers });
    expect(read.statusCode, read.body).toBe(200);
    example.before = { etag: String(read.headers.etag), workingCopy: read.json() };
    const request = {
      method: "PUT" as const,
      url: `${path}/color-basis`,
      headers: writeHeaders("basis-http-manual-choice", String(read.headers.etag)),
      payload: { mode: "manual", element: "wood", reason: "内部配色决定请勿公开" },
    };
    const first = await app.inject(request);
    expect(first.statusCode, first.body).toBe(200);
    const replay = await app.inject(request);
    expect(replay.json()).toEqual(first.json());
    example.change = { etag: String(first.headers.etag), result: first.json() };
    expect(first.headers["cache-control"]).toBe("no-store");
    const workspace = await app.inject({ method: "GET", url: path, headers });
    expect(workspace.headers.etag).toBe(first.headers.etag);
    example.after = { etag: String(workspace.headers.etag), workingCopy: workspace.json() };
    const summary = (await providers.operations.dayDetail("2026-09-18")).summary;
    expect(summary.colorBasis).toBeUndefined();
    expect(summary.pendingCorrection?.colorBasis).toEqual({
      mode: "manual",
      element: "wood",
      elementLabel: "木",
    });
    expect(workspace.json().modules.calendar_algorithm.calendar).toEqual(
      original.calendar_algorithm?.calendar,
    );
    expect(workspace.json().modules.calendar_algorithm.tiers[0].element).toBe("fire");
    expect(workspace.json().preview.content).toBeNull();
    const choices = await app.inject({
      method: "GET",
      url: `${path}/outfits/required_alternative`,
      headers,
    });
    expect(choices.statusCode, choices.body).toBe(200);
    expect(choices.json().candidates).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          plan: expect.objectContaining({ planVersion: plans.get("dual")!.planVersion }),
          hardEligible: true,
        }),
      ]),
    );
    expect(
      (
        await app.inject({
          ...request,
          headers: writeHeaders("basis-http-stale-revision", String(read.headers.etag)),
        })
      ).statusCode,
    ).toBe(412);
    expect(generate).not.toHaveBeenCalled();
  });

  it("generates each fixed plan using the effective basis and publishes the same colors from preview to anonymous today", async () => {
    for (const [slot, kind] of [
      ["required_alternative", "dual"],
      ["required_primary", "mono"],
    ] as const) {
      const choices = await app.inject({ method: "GET", url: `${path}/outfits/${slot}`, headers });
      const selected = await app.inject({
        method: "PUT",
        url: `${path}/outfits/${slot}`,
        headers: writeHeaders(`basis-http-choose-${kind}`, String(choices.headers.etag)),
        payload: {
          planVersion: plans.get(kind)!.planVersion,
          assetId: null,
          allowRecentReuse: false,
          reason: "选用人工配色方案",
        },
      });
      expect(selected.statusCode, selected.body).toBe(202);
      expect(await worker.runOne()).toBe("generated");
    }
    expect(generate).toHaveBeenCalledTimes(2);
    expect(generate.mock.calls[0]![0].prompt).toContain("红色（主色）");
    expect(generate.mock.calls[0]![0].prompt).toContain("绿色（辅助色）");
    const workspace = await app.inject({ method: "GET", url: path, headers });
    const preview = workspace.json().preview.content;
    example.ready = { etag: String(workspace.headers.etag), workingCopy: workspace.json() };
    expect(preview?.colorBasis).toEqual({ mode: "manual", element: "wood", elementLabel: "木" });
    const apply = await app.inject({
      method: "POST",
      url: `${path}/apply`,
      headers: writeHeaders("basis-http-apply-manual", String(workspace.headers.etag)),
      payload: { reason: "应用本日人工配色" },
    });
    expect(apply.statusCode, apply.body).toBe(200);
    const today = await app.inject({ method: "GET", url: "/api/v1/today" });
    expect(today.statusCode, today.body).toBe(200);
    publishedVersion = today.json().content.versions.contentVersion;
    const calendarDay = (await providers.operations.calendar("2026-09")).items.find(
      (item) => item.fortuneDate === "2026-09-18",
    )!;
    expect(calendarDay.colorBasis).toEqual(today.json().content.colorBasis);
    expect(calendarDay.pendingCorrection).toBeNull();
    expect(calendarDay.dayElement).toBe("earth");
    example.today = today.json();
    expect(today.json().content.colorBasis).toEqual(preview.colorBasis);
    expect(today.json().content.tiers).toEqual(preview.tiers);
    expect(today.json().content.calendar).toEqual(original.calendar_algorithm?.calendar);
    expect(today.headers["cache-control"]).toContain("s-maxage=60");
    expect(today.body).not.toContain("basis-http-operator");
    expect(today.body).not.toContain("内部配色决定请勿公开");
    expect(today.body).not.toContain("decisionId");
    expect((await lifecycleStore.findDraft("basis-http-source"))?.modules).toEqual(original);
    if (process.env.FIVE_WRITE_COLOR_BASIS_EXAMPLE === "1")
      await writeFile(
        resolve(process.cwd(), "../../docs/api/examples/day-color-basis.json"),
        JSON.stringify(example, null, 2) + "\n",
      );
  });

  it("restores automatic on a new working copy and replaces publication without rewriting the manual version", async () => {
    const priorVersion = publishedVersion;
    const before = await lifecycleStore.readVersionView(priorVersion);
    const oldSnapshot = structuredClone(before!.version.snapshot);
    const oldToday = await app.inject({ method: "GET", url: "/api/v1/today" });
    const opened = await app.inject({
      method: "POST",
      url: "/admin/api/v1/day-corrections",
      headers,
      payload: { fortuneDate: "2026-09-18" },
    });
    expect(opened.statusCode, opened.body).toBe(200);
    expect(opened.json().sourceContentVersion).toBe(priorVersion);
    const target = `/admin/api/v1/day-corrections/${opened.json().correctionId}`;
    const restored = await app.inject({
      method: "PUT",
      url: `${target}/color-basis`,
      headers: writeHeaders("basis-http-restore-auto", String(opened.headers.etag)),
      payload: { mode: "automatic", reason: "恢复系统配色" },
    });
    expect(restored.statusCode, restored.body).toBe(200);
    expect(restored.json().invalidatedImageSlots).toEqual(
      expect.arrayContaining(["required_primary", "required_alternative"]),
    );
    const during = await providers.operations.dayDetail("2026-09-18");
    expect(during.summary.colorBasis).toEqual({
      mode: "manual",
      element: "wood",
      elementLabel: "木",
    });
    expect(during.summary.pendingCorrection?.colorBasis).toEqual({
      mode: "automatic",
      element: "earth",
      elementLabel: "土",
    });
    expect(during.preview?.colorBasis).toEqual(during.summary.colorBasis);
    if (process.env.FIVE_WRITE_CALENDAR_BASIS_EXAMPLE === "1") {
      const copy = await app.inject({ method: "GET", url: target, headers });
      const selections: Record<string, unknown> = {};
      for (const slot of ["required_primary", "required_alternative", "optional"]) {
        const selection = await app.inject({
          method: "GET",
          url: `${target}/outfits/${slot}`,
          headers,
        });
        selections[slot] = { etag: String(selection.headers.etag), data: selection.json() };
      }
      const images: Record<string, { mediaType: string; base64: string }> = {};
      for (const look of during.preview?.looks ?? []) {
        const stored = (
          await pool.query<{ storage_key: string }>(
            "SELECT storage_key FROM daily_image_assets WHERE asset_id=$1",
            [look.coverImage.assetId],
          )
        ).rows[0]!;
        images[look.coverImage.assetId] = {
          mediaType: look.coverImage.mediaType,
          base64: (await readFile(resolve(directory, stored.storage_key))).toString("base64"),
        };
      }
      await writeFile(
        resolve(process.cwd(), "../../docs/api/examples/admin-calendar-basis.json"),
        JSON.stringify(
          {
            description:
              "Synthetic operational read-model fixture. Displayed manual publication and an unsubmitted automatic edit are separate. No real operator or image provider.",
            detail: during,
            calendar: await providers.operations.calendar("2026-09"),
            overview: await providers.operations.overview(),
            session: { etag: String(copy.headers.etag), workingCopy: copy.json() },
            selections,
            images,
          },
          null,
          2,
        ) + "\n",
      );
    }
    const unsavedCopy = await app.inject({ method: "GET", url: target, headers });
    expect(unsavedCopy.json().preview.content).toBeNull();
    const pendingJobs = (
      await pool.query("SELECT * FROM day_correction_image_jobs ORDER BY job_id")
    ).rows;
    const textCommand = {
      kind: "set_tier_explanation",
      tierCode: "da_ji",
      explanation: "白色通勤搭配可先整理文案，图片稍后补充。",
    };
    const savedText = await app.inject({
      method: "PATCH",
      url: target,
      headers: { ...headers, "if-match": String(unsavedCopy.headers.etag) },
      payload: textCommand,
    });
    expect(savedText.statusCode, savedText.body).toBe(200);
    const savedCopy = await app.inject({ method: "GET", url: target, headers });
    expect(savedCopy.json().modules.calendar_algorithm.tiers[0].explanation).toBe(
      textCommand.explanation,
    );
    expect(savedCopy.json().preview.content).toBeNull();
    expect(savedCopy.headers.etag).not.toBe(unsavedCopy.headers.etag);
    expect(savedCopy.json().status).toBe("open");
    expect(
      (await pool.query("SELECT * FROM day_correction_image_jobs ORDER BY job_id")).rows,
    ).toEqual(pendingJobs);
    const staleSave = await app.inject({
      method: "PATCH",
      url: target,
      headers: { ...headers, "if-match": String(unsavedCopy.headers.etag) },
      payload: { ...textCommand, explanation: "过时页面不能覆盖已保存文案" },
    });
    expect(staleSave.statusCode).toBe(412);
    const displayed = await app.inject({ method: "GET", url: "/api/v1/today" });
    expect(displayed.json().content).toEqual(oldToday.json().content);
    expect((await lifecycleStore.readVersionView(priorVersion))!.version.snapshot).toEqual(
      oldSnapshot,
    );
    if (process.env.FIVE_WRITE_COPY_SAVE_EXAMPLE === "1") {
      await writeFile(
        resolve(process.cwd(), "../../docs/api/examples/admin-copy-save.json"),
        JSON.stringify(
          {
            description:
              "Synthetic HTTP and PostgreSQL capture: text save with missing images, no publication or generation.",
            command: textCommand,
            before: { etag: String(unsavedCopy.headers.etag), workingCopy: unsavedCopy.json() },
            patch: { etag: String(savedText.headers.etag), data: savedText.json() },
            after: { etag: String(savedCopy.headers.etag), workingCopy: savedCopy.json() },
          },
          null,
          2,
        ) + "\n",
      );
    }
    expect(
      (await app.inject({ method: "GET", url: "/api/v1/today" })).json().content.versions
        .contentVersion,
    ).toBe(priorVersion);
    for (const [slot, kind, colors] of [
      ["required_alternative", "dual", ["white", "coffee"]],
      ["required_primary", "mono", ["white", "ivory"]],
    ] as const) {
      const plan = plans.get(kind)!;
      const definition = structuredClone(plan.definition);
      definition.name = `系统土日${kind}方案`;
      definition.parts[0]!.colors[0]!.colorCode = colors[0];
      definition.parts[1]!.colors[0]!.colorCode = colors[1];
      const created = await app.inject({
        method: "POST",
        url: "/admin/api/v1/outfit-plans",
        headers: writeHeaders(`basis-auto-plan-${kind}`),
        payload: { templateVersion: plan.templateVersion, definition, reason: "保存系统依据配色" },
      });
      expect(created.statusCode, created.body).toBe(201);
      const choices = await app.inject({
        method: "GET",
        url: `${target}/outfits/${slot}`,
        headers,
      });
      const selected = await app.inject({
        method: "PUT",
        url: `${target}/outfits/${slot}`,
        headers: writeHeaders(`basis-auto-choose-${kind}`, String(choices.headers.etag)),
        payload: {
          planVersion: created.json().planVersion,
          assetId: null,
          allowRecentReuse: false,
          reason: "选用恢复自动后的方案",
        },
      });
      expect(selected.statusCode, selected.body).toBe(202);
      expect(await worker.runOne()).toBe("generated");
    }
    const workspace = await app.inject({ method: "GET", url: target, headers });
    const applied = await app.inject({
      method: "POST",
      url: `${target}/apply`,
      headers: writeHeaders("basis-auto-apply-restored", String(workspace.headers.etag)),
      payload: { reason: "让系统配色重新生效" },
    });
    expect(applied.statusCode, applied.body).toBe(200);
    const today = await app.inject({
      method: "GET",
      url: "/api/v1/today",
      headers: { "if-none-match": String(oldToday.headers.etag) },
    });
    expect(today.statusCode, today.body).toBe(200);
    expect(today.json().content.colorBasis).toEqual({
      mode: "automatic",
      element: "earth",
      elementLabel: "土",
    });
    expect(today.json().content.tiers).toEqual(
      original.calendar_algorithm?.tiers.map((tier) =>
        tier.tierCode === "da_ji" ? { ...tier, explanation: textCommand.explanation } : tier,
      ),
    );
    expect(today.json().content.versions.contentVersion).not.toBe(priorVersion);
    const previous = await lifecycleStore.readVersionView(priorVersion);
    expect(previous?.version.state).toBe("superseded");
    expect(previous?.version.snapshot).toEqual(oldSnapshot);
    const finalOverview = await providers.operations.overview();
    expect(finalOverview.current.pendingCorrection).toBeNull();
    expect(finalOverview.current.colorBasis).toEqual(today.json().content.colorBasis);
    expect(generate).toHaveBeenCalledTimes(4);
  });

  it("refuses to freeze a copied decision that has no matching immutable record for its date", async () => {
    const source = await lifecycleStore.readVersionView(publishedVersion);
    if (!source?.version.snapshot.calendar_algorithm?.colorBasis)
      throw new Error("Missing manual version fixture");
    const modules = structuredClone(source.version.snapshot);
    modules.calendar_algorithm!.colorBasis!.decisionId = "forged-basis-without-record";
    await pool.query(
      "INSERT INTO content_drafts(draft_id,fortune_date,draft_revision,modules,created_at,updated_at) VALUES('basis-http-forged','2026-09-18',1,$1::jsonb,$2,$2)",
      [JSON.stringify(modules), instant],
    );
    expect(
      await lifecycle.submitCorrectionDraft({
        draftId: "basis-http-forged",
        expectedDraftRevision: 1,
        actorId: principal.accountId,
        requestId: "basis-forged-submit",
        idempotencyKey: "basis-forged-freeze-attempt",
      }),
    ).toEqual({ kind: "invalid_state" });
  });
});
