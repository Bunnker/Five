import { OutfitImageIntake } from "./outfit-image-intake";
import { PostgresOutfitImageIntakeStore } from "./postgres-outfit-image-intake.store";
import { ImageInspectionService } from "./image-inspection.service";
import { PostgresImageInspectionStore } from "./postgres-image-inspection.store";
import { planDateReasons } from "./outfit-library.rules";
import "reflect-metadata";
import { createHash } from "node:crypto";

import { readFileSync } from "node:fs";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { resolve } from "node:path";

import type { components } from "@five/api-contract";
import { isAdminImageAsset } from "@five/api-contract/runtime";
import { Module } from "@nestjs/common";
import { APP_FILTER, NestFactory } from "@nestjs/core";
import { FastifyAdapter, type NestFastifyApplication } from "@nestjs/platform-fastify";
import { Pool } from "pg";
import sharp from "sharp";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import { HmacSecretDigester } from "../admin-auth/admin-auth.crypto";
import type { AdminAuthService, SessionPrincipal } from "../admin-auth/admin-auth.service";
import { AdminHttpExceptionFilter } from "../admin-http/admin-http-exception.filter";
import { AdminOutfitLibraryController } from "../admin-http/admin-outfit-library.controller";
import { OUTFIT_LIBRARY_SERVICE } from "../admin-http/admin-http.providers";
import { installAdminRequestProtection } from "../admin-http/admin-request-protection";
import { parseDayCorrectionEtag } from "../admin-http/admin-content.validation";
import { RequestContextResolver } from "../request-context/request-context-resolver";
import { StructuredDailyContentGenerator } from "../content-production/structured-daily-content.generator";
import { prepareImmediatePublicationModules } from "../content-lifecycle/immediate-publication-modules";
import { OutfitLibraryService } from "./outfit-library.service";
import { initializeOutfitTemplates } from "./outfit-library.seeds";
import { OutfitLibraryCursor } from "./outfit-library.tokens";
import type { OutfitImageProfile, OutfitPlan, OutfitTemplate } from "./outfit-library.types";
import { isOutfitSchema } from "./outfit-library.validation";
import { PostgresOutfitLibraryStore } from "./postgres-outfit-library.store";
import { PostgresOutfitGenerationCheckpoints } from "./postgres-outfit-generation-checkpoints";
import { PostgresDayCorrectionImageJobStore } from "../day-correction/postgres-day-correction-image-job.store";
import { ContentLifecycleService } from "../content-lifecycle/content-lifecycle.service";
import { PostgresContentLifecycleStore } from "../content-lifecycle/postgres-content-lifecycle.store";
import { DailyImageAssetService } from "../daily-images/daily-image-asset.service";
import { LocalBinaryImageAssetStore } from "../daily-images/local-binary-image-asset.store";
import { DailyImageCandidateUploader } from "../content-production/daily-image-candidate.uploader";
import { DayCorrectionImageWorker } from "../day-correction/day-correction-image.worker";
import type { ImageGenerator } from "../content-production/openai-image.generator";
import { ContentReleaseService } from "../content-release/content-release.service";
import { PostgresContentReleaseStore } from "../content-release/postgres-content-release.store";
import { projectPublishedDailyContent } from "../today/published-content-projector";

const databaseUrl = process.env.FIVE_OUTFIT_LIBRARY_OPERATIONS_TEST_DATABASE_URL;
const describeDatabase = databaseUrl === undefined ? describe.skip : describe;
let library: OutfitLibraryService;
let generationAvailable = false;
const instant = new Date("2026-09-08T06:00:00Z");
const resolver = new RequestContextResolver({ now: () => new Date(instant) });
const principal: SessionPrincipal = {
  accountId: "outfit-test-operator",
  credentialRevision: 1,
  username: "operator",
  csrfToken: "c".repeat(43),
  sessionTokenDigest: Buffer.alloc(32, 3),
  issuedAt: instant,
  absoluteExpiresAt: new Date("2026-09-09T06:00:00Z"),
  idleExpiresAt: new Date("2026-09-08T08:00:00Z"),
};
const authentication = {
  authenticateSession: vi.fn(async () => principal),
  preflight: vi.fn(),
  recordCsrfRejected: vi.fn(async () => undefined),
} as unknown as AdminAuthService;

@Module({
  controllers: [AdminOutfitLibraryController],
  providers: [
    { provide: OUTFIT_LIBRARY_SERVICE, useFactory: () => library },
    { provide: RequestContextResolver, useValue: resolver },
    { provide: APP_FILTER, useClass: AdminHttpExceptionFilter },
  ],
})
class LibraryHttpTestModule {}

const fixtures = JSON.parse(
  readFileSync(resolve(process.cwd(), "../../docs/api/examples/outfit-library.json"), "utf8"),
) as Record<string, { example: { value: unknown } }>;
function fixture(name: string): unknown {
  const example = fixtures[name]?.example.value;
  if (example === undefined) throw new Error("Missing contract fixture");
  return structuredClone(example);
}

function approvedAsset(id: string): components["schemas"]["AdminImageAsset"] {
  return {
    assetId: id,
    fileUrl: `https://five.example/assets/${id}.png`,
    width: 800,
    height: 1000,
    mediaType: "image/png",
    altText: "黑色衬衫与白色长裤测试素材",
    sha256: "a".repeat(64),
    sourceType: "licensed",
    generationMethod: "owned_upload",
    declaredModel: null,
    promptVersion: null,
    generatedAt: null,
    reproductionReference: null,
    sourceMaterialReferences: ["test:owned-image"],
    rightsRecordIds: ["test-rights-record"],
    reviewStatus: "approved",
    rightsStatus: "cleared",
    aiLabelStatus: "not_applicable",
    manualReview: {
      reviewId: `review-${id}`,
      reviewerAccountId: principal.accountId,
      reviewedAt: instant.toISOString(),
      notes: "隔离测试材料",
      colorAndCopyConsistency: "passed",
      garmentAndPersonIntegrity: "passed",
      rightsAndIdentityRisk: "passed",
      scenarioAndImitability: "passed",
      mobileAndWechatPreview: "passed",
      aiLabelCompliance: "passed",
    },
  };
}

describeDatabase("outfit library HTTP and PostgreSQL workflow", () => {
  let pool: Pool;
  let app: NestFastifyApplication;
  let template: OutfitTemplate;
  let templateEtag: string;
  let firstVersion: string;
  let plan: OutfitPlan;
  let image: OutfitImageProfile;
  let imageEtag: string;
  let generatedDirectory: string | undefined;

  const baseHeaders = {
    cookie: `five_admin_session=${"s".repeat(43)}`,
    origin: "http://127.0.0.1:3000",
    "x-csrf-token": principal.csrfToken,
  };
  const writeHeaders = (key: string, etag?: string) => ({
    ...baseHeaders,
    "idempotency-key": key,
    ...(etag ? { "if-match": etag } : {}),
  });

  beforeAll(async () => {
    if (!new URL(databaseUrl!).pathname.startsWith("/five_outfit_ops_test_"))
      throw new Error("Library operations require an isolated disposable database");
    const { runner } = await import("node-pg-migrate");
    await runner({
      databaseUrl: databaseUrl!,
      dir: resolve(process.cwd(), "migrations"),
      direction: "up",
      migrationsTable: "pgmigrations",
      log: () => undefined,
    });
    pool = new Pool({ connectionString: databaseUrl, max: 6 });
    const digester = new HmacSecretDigester(Buffer.alloc(32, 8));
    library = new OutfitLibraryService(
      new PostgresOutfitLibraryStore(
        pool,
        new OutfitLibraryCursor((payload) => digester.digest("outfit-library-cursor", payload)),
        () => generationAvailable,
      ),
    );
    for (const id of ["library-image-a", "library-image-alias"]) {
      const asset = approvedAsset(id);
      expect(isAdminImageAsset(asset)).toBe(true);
      await pool.query(
        `INSERT INTO daily_image_assets (asset_id, storage_key, sha256, asset_json, uploaded_at)
        VALUES ($1,$2,$3,$4::jsonb,$5)`,
        [id, `aa/${asset.sha256}.png`, asset.sha256, JSON.stringify(asset), instant],
      );
    }
    app = await NestFactory.create<NestFastifyApplication>(
      LibraryHttpTestModule,
      new FastifyAdapter({ logger: false }),
      { logger: false },
    );
    installAdminRequestProtection(
      app.getHttpAdapter().getInstance(),
      authentication,
      new Set([baseHeaders.origin]),
    );
    await app.init();
  });
  afterAll(async () => {
    await app?.close();
    await pool?.end();
    if (generatedDirectory !== undefined)
      await rm(generatedDirectory, { recursive: true, force: true });
  });

  it("protects real library routes with session and CSRF checks before writes", async () => {
    for (const url of ["/outfit-templates", "/outfit-plans", "/outfit-images", "/outfit-uses"]) {
      const response = await app.inject({ method: "GET", url: `/admin/api/v1${url}` });
      expect(response.statusCode).toBe(401);
      expect(response.headers["cache-control"]).toBe("no-store");
    }
    const denied = await app.inject({
      method: "POST",
      url: "/admin/api/v1/outfit-templates",
      headers: { cookie: baseHeaders.cookie, origin: "https://untrusted.example" },
      payload: fixture("templateCreate") as object,
    });
    expect(denied.statusCode).toBe(403);
    expect(
      (await pool.query("SELECT count(*)::integer AS n FROM outfit_templates")).rows[0]?.n,
    ).toBe(0);
  });

  it("creates one template on repeated or concurrent submission and rejects changed intent", async () => {
    const send = () =>
      app.inject({
        method: "POST",
        url: "/admin/api/v1/outfit-templates",
        headers: writeHeaders("outfit-http-create-0001"),
        payload: fixture("templateCreate") as object,
      });
    const responses = await Promise.all([send(), send()]);
    expect(responses.map((response) => response.statusCode)).toEqual([201, 201]);
    expect(responses[0]!.json()).toEqual(responses[1]!.json());
    const value: unknown = responses[0]!.json();
    if (!isOutfitSchema("OutfitTemplate", value)) throw new Error("Invalid template response");
    template = value;
    templateEtag = String(responses[0]!.headers.etag);
    const payload = fixture("templateCreate");
    if (!isOutfitSchema("CreateOutfitTemplateRequest", payload)) throw new Error("Invalid fixture");
    payload.reason = "另一项创建意图";
    const conflict = await app.inject({
      method: "POST",
      url: "/admin/api/v1/outfit-templates",
      headers: writeHeaders("outfit-http-create-0001"),
      payload,
    });
    expect(conflict.statusCode).toBe(409);
    expect(conflict.json()).toMatchObject({ error: { code: "IDEMPOTENCY_KEY_REUSED" } });
    expect(
      (await pool.query("SELECT count(*)::integer AS n FROM outfit_templates")).rows[0]?.n,
    ).toBe(1);
    expect(
      (await pool.query("SELECT count(*)::integer AS n FROM outfit_library_events")).rows[0]?.n,
    ).toBe(1);
  });

  it("validates complete template fields and distinct garments", async () => {
    const payload = fixture("templateCreate");
    if (!isOutfitSchema("CreateOutfitTemplateRequest", payload)) throw new Error("Invalid fixture");
    payload.definition.parts[1]!.partId = payload.definition.parts[0]!.partId;
    const duplicate = await app.inject({
      method: "POST",
      url: "/admin/api/v1/outfit-templates",
      headers: writeHeaders("outfit-duplicate-parts"),
      payload,
    });
    expect(duplicate.statusCode).toBe(400);
    const extra = await app.inject({
      method: "POST",
      url: "/admin/api/v1/outfit-templates",
      headers: writeHeaders("outfit-unknown-fields"),
      payload: { ...payload, birthDate: "1990-01-01" },
    });
    expect(extra.statusCode).toBe(400);
  });

  it("freezes a version, detects stale writes and keeps the selected version while editing", async () => {
    const url = `/admin/api/v1/outfit-templates/${template.templateId}`;
    const missing = await app.inject({
      method: "PUT",
      url,
      headers: writeHeaders("outfit-missing-etag"),
      payload: fixture("templateCreate") as object,
    });
    expect(missing.statusCode).toBe(428);
    const frozen = await app.inject({
      method: "POST",
      url: `${url}/versions`,
      headers: writeHeaders("outfit-freeze-first", templateEtag),
      payload: fixture("templateFreeze") as object,
    });
    expect(frozen.statusCode).toBe(200);
    const value: unknown = frozen.json();
    if (!isOutfitSchema("OutfitTemplate", value) || value.selectedVersion === null)
      throw new Error("Missing frozen version");
    firstVersion = value.selectedVersion.templateVersion;
    const stale = await app.inject({
      method: "PUT",
      url,
      headers: writeHeaders("outfit-stale-save-0001", templateEtag),
      payload: fixture("templateCreate") as object,
    });
    expect(stale.statusCode).toBe(412);
    expect(stale.headers.etag).toBe(frozen.headers.etag);
    const definition = structuredClone(value.workingDefinition);
    definition.name = "改过名称的工作副本";
    const saved = await app.inject({
      method: "PUT",
      url,
      headers: writeHeaders("outfit-save-working-01", String(frozen.headers.etag)),
      payload: { definition, reason: "修改模板名称" },
    });
    expect(saved.statusCode).toBe(200);
    const updated: unknown = saved.json();
    if (!isOutfitSchema("OutfitTemplate", updated)) throw new Error("Invalid template response");
    expect(updated.selectedVersion?.definition.name).toBe(template.workingDefinition.name);
    expect(updated.workingDefinition.name).toBe(definition.name);
    template = updated;
    templateEtag = String(saved.headers.etag);
    const get = await app.inject({ method: "GET", url, headers: baseHeaders });
    expect(get.json()).toEqual(template);
    expect(get.headers.etag).toBe(templateEtag);
  });

  it("creates a complete concrete plan and rejects changed garment structure", async () => {
    const body = fixture("planCreate");
    if (!isOutfitSchema("CreateOutfitPlanRequest", body)) throw new Error("Invalid fixture");
    body.templateVersion = firstVersion;
    const created = await app.inject({
      method: "POST",
      url: "/admin/api/v1/outfit-plans",
      headers: writeHeaders("outfit-plan-create-01"),
      payload: body,
    });
    expect(created.statusCode).toBe(201);
    const value: unknown = created.json();
    if (!isOutfitSchema("OutfitPlan", value)) throw new Error("Invalid plan response");
    plan = value;
    const read = await app.inject({
      method: "GET",
      url: `/admin/api/v1/outfit-plans/${plan.planVersion}`,
      headers: baseHeaders,
    });
    expect(read.json()).toEqual(plan);
    const changed = structuredClone(body);
    changed.definition.parts[0]!.itemName = "另一件外套";
    const invalid = await app.inject({
      method: "POST",
      url: "/admin/api/v1/outfit-plans",
      headers: writeHeaders("outfit-plan-mismatch"),
      payload: changed,
    });
    expect(invalid.statusCode).toBe(400);
    const listed = await app.inject({
      method: "GET",
      url: `/admin/api/v1/outfit-plans?templateVersion=${firstVersion}`,
      headers: baseHeaders,
    });
    expect(listed.json()).toMatchObject({
      items: [{ planVersion: plan.planVersion }],
      nextCursor: null,
    });
  });

  it("keeps old assets unclassified until explicit confirmation and preserves original metadata", async () => {
    const url = "/admin/api/v1/outfit-images/library-image-a";
    const unclassified = await app.inject({ method: "GET", url, headers: baseHeaders });
    expect(unclassified.json()).toMatchObject({
      revision: 0,
      profile: null,
      reuseEligibility: { eligible: false, reasons: ["classification_pending"] },
    });
    const original = (
      await pool.query("SELECT asset_json FROM daily_image_assets WHERE asset_id='library-image-a'")
    ).rows;
    const body = fixture("profileSave");
    if (!isOutfitSchema("SaveOutfitImageProfileRequest", body)) throw new Error("Invalid fixture");
    body.definition.planVersions = [plan.planVersion];
    const saved = await app.inject({
      method: "PUT",
      url,
      headers: writeHeaders("outfit-profile-save-01", String(unclassified.headers.etag)),
      payload: body,
    });
    expect(saved.statusCode).toBe(200);
    const value: unknown = saved.json();
    if (!isOutfitSchema("OutfitImageProfile", value)) throw new Error("Invalid image response");
    image = value;
    imageEtag = String(saved.headers.etag);
    expect(image.reuseEligibility).toEqual({ eligible: true, reasons: [] });
    expect(
      (
        await pool.query(
          "SELECT asset_json FROM daily_image_assets WHERE asset_id='library-image-a'",
        )
      ).rows,
    ).toEqual(original);
    const wrong = structuredClone(body);
    wrong.definition.parts[0]!.colors[0]!.colorCode = "white";
    wrong.definition.parts[1]!.colors[0]!.colorCode = "black";
    const mismatched = await app.inject({
      method: "PUT",
      url,
      headers: writeHeaders("outfit-profile-wrong-01", imageEtag),
      payload: wrong,
    });
    expect(mismatched.statusCode).toBe(400);
    const listed = await app.inject({
      method: "GET",
      url: `/admin/api/v1/outfit-images?eligible=true&colorCode=black&category=top&planVersion=${plan.planVersion}`,
      headers: baseHeaders,
    });
    expect(listed.json()).toMatchObject({
      items: [{ assetId: "library-image-a" }],
      nextCursor: null,
    });
  });

  it("pauses reuse by appending a classification version and keeps previous classification readable", async () => {
    if (image.profile === null) throw new Error("Missing classified image");
    const response = await app.inject({
      method: "PUT",
      url: "/admin/api/v1/outfit-images/library-image-a",
      headers: writeHeaders("outfit-profile-pause-01", imageEtag),
      payload: {
        definition: image.profile.definition,
        confirmed: true,
        reuseEnabled: false,
        reason: "暂停未来使用",
      },
    });
    expect(response.statusCode).toBe(200);
    expect(response.json()).toMatchObject({
      revision: 2,
      reuseEligibility: { eligible: false, reasons: ["reuse_disabled"] },
    });
    expect(
      (
        await pool.query(
          "SELECT revision, reuse_enabled FROM outfit_image_profile_versions ORDER BY revision",
        )
      ).rows,
    ).toEqual([
      { revision: "1", reuse_enabled: true },
      { revision: "2", reuse_enabled: false },
    ]);
  });

  it("uses filter-bound cursors and rejects malformed or cross-filter pagination", async () => {
    for (let index = 0; index < 2; index += 1) {
      const body = fixture("templateCreate");
      if (!isOutfitSchema("CreateOutfitTemplateRequest", body)) throw new Error("Invalid fixture");
      body.definition.name = `分页模板 ${index + 1}`;
      const response = await app.inject({
        method: "POST",
        url: "/admin/api/v1/outfit-templates",
        headers: writeHeaders(`outfit-page-create-${index}`),
        payload: body,
      });
      expect(response.statusCode).toBe(201);
    }
    const first = await app.inject({
      method: "GET",
      url: "/admin/api/v1/outfit-templates?limit=2&month=9",
      headers: baseHeaders,
    });
    const page: unknown = first.json();
    if (!isOutfitSchema("OutfitTemplatePage", page) || page.nextCursor === null)
      throw new Error("Expected a cursor");
    const second = await app.inject({
      method: "GET",
      url: `/admin/api/v1/outfit-templates?limit=2&month=9&cursor=${encodeURIComponent(page.nextCursor)}`,
      headers: baseHeaders,
    });
    expect(second.statusCode).toBe(200);
    const next: unknown = second.json();
    if (!isOutfitSchema("OutfitTemplatePage", next)) throw new Error("Invalid second page");
    expect(new Set([...page.items, ...next.items].map((item) => item.templateId)).size).toBe(3);
    for (const url of [
      `/admin/api/v1/outfit-templates?month=10&cursor=${encodeURIComponent(page.nextCursor)}`,
      "/admin/api/v1/outfit-templates?cursor=invalid",
      "/admin/api/v1/outfit-templates?limit=500",
      "/admin/api/v1/outfit-images?eligible=perhaps",
      "/admin/api/v1/outfit-uses?fortuneDate=2026-02-30",
    ])
      expect((await app.inject({ method: "GET", url, headers: baseHeaders })).statusCode).toBe(400);
  });

  it("supports template availability and exposes only real usage records", async () => {
    const response = await app.inject({
      method: "PUT",
      url: `/admin/api/v1/outfit-templates/${template.templateId}/availability`,
      headers: writeHeaders("outfit-disable-template", templateEtag),
      payload: { enabled: false, reason: "暂停后续选择" },
    });
    expect(response.statusCode).toBe(200);
    expect(response.json()).toMatchObject({ enabled: false });
    const usage = await app.inject({
      method: "GET",
      url: "/admin/api/v1/outfit-uses",
      headers: baseHeaders,
    });
    expect(usage.json()).toEqual({ items: [], nextCursor: null });
    expect(usage.headers["cache-control"]).toBe("no-store");
    const missing = await app.inject({
      method: "GET",
      url: "/admin/api/v1/outfit-plans/not-an-existing-plan",
      headers: baseHeaders,
    });
    expect(missing.statusCode).toBe(404);
  });

  it("initializes twenty templates idempotently without overwriting subsequent operator edits", async () => {
    const context = (idempotencyKey: string) => ({
      actorId: "system-outfit-seeds",
      idempotencyKey,
      requestId: "outfit-seed-integration-request",
      occurredAt: instant.toISOString(),
    });
    expect(await initializeOutfitTemplates(library, context)).toEqual({
      initialized: 20,
      conflicts: [],
    });
    const before = (await pool.query("SELECT count(*)::integer AS n FROM outfit_templates")).rows[0]
      ?.n;
    expect(before).toBe(23);
    const seed = await pool.query<{ template_id: string }>(
      "SELECT template_id FROM outfit_templates WHERE working_definition ->> 'familyId' = 'shirt_straight'",
    );
    const current = await library.getTemplate(seed.rows[0]!.template_id);
    if (current.kind !== "ok" || current.etag === null)
      throw new Error("Missing initialized template");
    const changed = await library.saveTemplate(
      current.value.templateId,
      {
        definition: { ...current.value.workingDefinition, name: "维护者整理后的模板" },
        reason: "修改种子模板",
      },
      {
        ...context("operator-adjust-seed-template"),
        actorId: principal.accountId,
        ifMatch: current.etag,
      },
    );
    expect(changed.kind).toBe("ok");
    expect(await initializeOutfitTemplates(library, context)).toEqual({
      initialized: 20,
      conflicts: [],
    });
    expect(
      (await pool.query("SELECT count(*)::integer AS n FROM outfit_templates")).rows[0]?.n,
    ).toBe(before);
    const retained = await library.getTemplate(current.value.templateId);
    expect(retained).toMatchObject({
      kind: "ok",
      value: { workingDefinition: { name: "维护者整理后的模板" } },
    });
  });

  const selectionUrl =
    "/admin/api/v1/day-corrections/outfit-selection-correction/outfits/required_alternative";
  let selectionModules: components["schemas"]["DraftModules"];

  it("reads ranked date candidates through the protected route without reserving or generating", async () => {
    const currentTemplate = await library.getTemplate(template.templateId);
    const currentImage = await library.getImage(image.assetId);
    if (
      currentTemplate.kind !== "ok" ||
      currentImage.kind !== "ok" ||
      currentImage.value.profile === null
    )
      throw new Error("Missing catalogue state");
    const context = (key: string, etag: string | null) => ({
      actorId: principal.accountId,
      requestId: "outfit-selection-http-check",
      occurredAt: instant.toISOString(),
      idempotencyKey: key,
      ifMatch: etag!,
    });
    expect(
      (
        await library.setTemplateAvailability(
          template.templateId,
          { enabled: true, reason: "验证日期选用" },
          context("selection-enable-template", currentTemplate.etag),
        )
      ).kind,
    ).toBe("ok");
    expect(
      (
        await library.saveImage(
          image.assetId,
          {
            definition: currentImage.value.profile.definition,
            confirmed: true,
            reuseEnabled: true,
            reason: "验证日期选用",
          },
          context("selection-enable-image", currentImage.etag),
        )
      ).kind,
    ).toBe("ok");
    const selectionAssets = ["library-old-primary", "library-old-alternative"].map((id, index) => ({
      ...approvedAsset(id),
      sha256: (index === 0 ? "b" : "c").repeat(64),
    }));
    for (const asset of selectionAssets)
      await pool.query(
        `INSERT INTO daily_image_assets
      (asset_id,storage_key,sha256,asset_json,uploaded_at) VALUES ($1,$2,$3,$4::jsonb,$5)`,
        [
          asset.assetId,
          `${asset.sha256.slice(0, 2)}/${asset.sha256}.png`,
          asset.sha256,
          JSON.stringify(asset),
          instant,
        ],
      );
    const prepared = prepareImmediatePublicationModules(
      new StructuredDailyContentGenerator().generate("2026-09-08"),
      selectionAssets.map((asset, index) => ({
        asset,
        draftId: "outfit-selection-draft",
        fortuneDate: "2026-09-08",
        imageSlot: index === 0 ? "required_primary" : "required_alternative",
        reviewLocked: true,
        selectedForSlot: true,
        selectionSource: "correction_library",
        storageKey: `${asset.sha256.slice(0, 2)}/${asset.sha256}.png`,
        uploadedAt: instant.toISOString(),
      })),
    );
    if (prepared === null) throw new Error("Missing selection draft modules");
    selectionModules = prepared;
    await pool.query("INSERT INTO content_lifecycle_days (fortune_date) VALUES ('2026-09-08')");
    await pool.query(
      `INSERT INTO content_drafts (draft_id, fortune_date, draft_revision, modules, created_at, updated_at)
      VALUES ('outfit-selection-draft','2026-09-08',3,$1::jsonb,$2,$2)`,
      [JSON.stringify(selectionModules), instant],
    );
    await pool.query(`INSERT INTO content_drafts (draft_id,fortune_date,draft_revision,modules,created_at,updated_at)
      SELECT 'outfit-selection-source',fortune_date,1,modules,created_at,updated_at FROM content_drafts
      WHERE draft_id='outfit-selection-draft'`);
    await pool.query(
      `INSERT INTO day_corrections (correction_id,fortune_date,draft_id,baseline_lifecycle_revision,
      correction_revision,status,created_at,updated_at,source_draft_id)
      VALUES ('outfit-selection-correction','2026-09-08','outfit-selection-draft',0,2,'open',$1,$1,'outfit-selection-source')`,
      [instant],
    );
    expect((await app.inject({ method: "GET", url: selectionUrl })).statusCode).toBe(401);
    const response = await app.inject({ method: "GET", url: selectionUrl, headers: baseHeaders });
    expect(response.statusCode).toBe(200);
    expect(response.headers["cache-control"]).toBe("no-store");
    expect(parseDayCorrectionEtag(String(response.headers.etag))).toEqual({
      correctionRevision: 2,
      draftRevision: 3,
    });
    const selection: unknown = response.json();
    if (!isOutfitSchema("DayOutfitSelection", selection))
      throw new Error("Invalid date selection response");
    expect(selection).toMatchObject({ fortuneDate: "2026-09-08", currentUse: null });
    expect(selection.candidates[0]).toMatchObject({
      assetId: image.assetId,
      plan: { planVersion: plan.planVersion },
      hardEligible: true,
      reasons: [],
    });
    expect(selection.candidates.find((candidate) => candidate.requiresGeneration)).toMatchObject({
      hardEligible: false,
      reasons: ["generation_unconfigured"],
    });
    expect(
      (await pool.query("SELECT count(*)::integer AS n FROM daily_outfit_uses")).rows[0]?.n,
    ).toBe(0);
    expect(
      (await pool.query("SELECT count(*)::integer AS n FROM day_correction_image_jobs")).rows[0]?.n,
    ).toBe(0);
    const page = await app.inject({
      method: "GET",
      url: `${selectionUrl}?limit=1`,
      headers: baseHeaders,
    });
    const cursor = page.json<{ nextCursor: string }>().nextCursor;
    expect(cursor.length).toBeLessThanOrEqual(256);
    const second = await app.inject({
      method: "GET",
      url: `${selectionUrl}?limit=1&cursor=${cursor}`,
      headers: baseHeaders,
    });
    expect(second.statusCode).toBe(200);
    expect(second.json()).toMatchObject({
      candidates: [{ requiresGeneration: true }],
      nextCursor: null,
    });
    for (const url of [
      `${selectionUrl}?limit=0`,
      `${selectionUrl}?month=9`,
      `${selectionUrl}?cursor=invalid`,
      `${selectionUrl.replace("required_alternative", "optional")}?cursor=${cursor}`,
      selectionUrl.replace("required_alternative", "invalid-slot"),
    ])
      expect((await app.inject({ method: "GET", url, headers: baseHeaders })).statusCode).toBe(400);
    expect(
      (
        await app.inject({
          method: "GET",
          url: selectionUrl.replace("outfit-selection-correction", "missing-correction"),
          headers: baseHeaders,
        })
      ).statusCode,
    ).toBe(404);
  });

  it("invalidates an old candidate page when a future reservation changes the evidence", async () => {
    const page = await app.inject({
      method: "GET",
      url: `${selectionUrl}?limit=1`,
      headers: baseHeaders,
    });
    const cursor = page.json<{ nextCursor: string }>().nextCursor;
    await pool.query("INSERT INTO content_lifecycle_days (fortune_date) VALUES ('2026-09-10')");
    await pool.query(
      `INSERT INTO content_drafts (draft_id,fortune_date,draft_revision,modules,created_at,updated_at)
      VALUES ('outfit-future-draft','2026-09-10',1,'{}',$1,$1)`,
      [instant],
    );
    await pool.query(
      `INSERT INTO daily_outfit_uses (use_id,revision,fortune_date,draft_id,image_slot,plan_version,
      origin,status,reason,created_at,updated_at) VALUES ('outfit-future-use',1,'2026-09-10','outfit-future-draft',
      'required_alternative',$1,'generated','reserved','等待方案图片',$2,$2)`,
      [plan.planVersion, instant],
    );
    const stale = await app.inject({
      method: "GET",
      url: `${selectionUrl}?limit=1&cursor=${cursor}`,
      headers: baseHeaders,
    });
    expect(stale.statusCode).toBe(400);
    const fresh = await app.inject({ method: "GET", url: selectionUrl, headers: baseHeaders });
    expect(fresh.statusCode).toBe(200);
    const selection: unknown = fresh.json();
    if (!isOutfitSchema("DayOutfitSelection", selection))
      throw new Error("Invalid selection response");
    expect(selection.candidates[0]).toMatchObject({
      hardEligible: true,
      reasons: ["future_reserved"],
    });
  });

  it("recognizes an old sibling cover under another asset ID with the same bytes", async () => {
    await pool.query(
      `UPDATE content_drafts SET draft_revision=draft_revision+1,
      modules=jsonb_set(modules,'{visual_and_rights,looks}', $1::jsonb)
      WHERE draft_id='outfit-selection-draft'`,
      [
        JSON.stringify([
          {
            imageSlot: "required_primary",
            coverAssetId: "library-image-alias",
            audience: plan.definition.audience,
          },
          { imageSlot: "required_alternative", audience: plan.definition.audience },
        ]),
      ],
    );
    const response = await app.inject({ method: "GET", url: selectionUrl, headers: baseHeaders });
    expect(response.statusCode).toBe(200);
    const value: unknown = response.json();
    if (!isOutfitSchema("DayOutfitSelection", value)) throw new Error("Invalid candidate response");
    expect(value.candidates.find((candidate) => candidate.assetId === image.assetId)).toMatchObject(
      {
        hardEligible: false,
        reasons: expect.arrayContaining(["same_day_duplicate"]),
      },
    );
  });

  it("selects the plan, text, original asset and reservation atomically and replays the same intent", async () => {
    await pool.query(
      "UPDATE content_drafts SET modules=$1::jsonb,draft_revision=draft_revision+1 WHERE draft_id='outfit-selection-draft'",
      [JSON.stringify(selectionModules)],
    );
    const read = await app.inject({ method: "GET", url: selectionUrl, headers: baseHeaders });
    const originalAsset = (
      await pool.query("SELECT asset_json FROM daily_image_assets WHERE asset_id=$1", [
        image.assetId,
      ])
    ).rows[0];
    const payload = {
      planVersion: plan.planVersion,
      assetId: image.assetId,
      allowRecentReuse: true,
      reason: "素材不足，允许放宽本次轮换间隔",
    };
    const headers = writeHeaders("select-library-outfit-http", String(read.headers.etag));
    const [first, repeat] = await Promise.all([
      app.inject({ method: "PUT", url: selectionUrl, headers, payload }),
      app.inject({ method: "PUT", url: selectionUrl, headers, payload }),
    ]);
    expect(first.statusCode, first.body).toBe(200);
    expect(repeat.statusCode, repeat.body).toBe(200);
    expect(first.json()).toEqual(repeat.json());
    expect(first.headers.etag).toBe(repeat.headers.etag);
    const value: unknown = first.json();
    if (!isOutfitSchema("DayOutfitSelectionResult", value))
      throw new Error("Invalid selection write result");
    expect(value.use).toMatchObject({
      origin: "library",
      status: "reserved",
      planVersion: plan.planVersion,
      assetId: image.assetId,
    });
    expect(value.generationJobId).toBeNull();
    const rows = await pool.query<{ modules: unknown }>(
      "SELECT modules FROM content_drafts WHERE draft_id='outfit-selection-draft'",
    );
    const modules = rows.rows[0]!.modules;
    if (!isOutfitSchema("DraftModules", modules)) throw new Error("Invalid saved modules");
    expect(modules.copy_and_formula?.outfitFormulas).toHaveLength(3);
    const look = modules.visual_and_rights?.looks.find(
      (item) => item.imageSlot === "required_alternative",
    );
    expect(look).toMatchObject({
      title: plan.definition.name,
      coverAssetId: image.assetId,
      detailAssetIds: [],
      items: [
        { category: "top", colorCode: "black" },
        { category: "bottom", colorCode: "white" },
      ],
      alternatives: plan.definition.alternatives,
    });
    expect(
      modules.copy_and_formula?.outfitFormulas.find((item) => item.formulaId === look?.formulaId),
    ).toMatchObject({
      lookIds: [look?.lookId],
      disclaimer: `${plan.definition.purpose}。${plan.definition.tip}`,
      slots: [{ colorCodes: ["black"] }, { colorCodes: ["white"] }],
    });
    expect(
      (
        await pool.query("SELECT asset_json FROM daily_image_assets WHERE asset_id=$1", [
          image.assetId,
        ])
      ).rows[0],
    ).toEqual(originalAsset);
    expect(
      (
        await pool.query(
          "SELECT count(*)::integer AS n FROM daily_outfit_uses WHERE draft_id='outfit-selection-draft'",
        )
      ).rows[0]?.n,
    ).toBe(1);
    expect(
      (await pool.query("SELECT count(*)::integer AS n FROM day_correction_image_jobs")).rows[0]?.n,
    ).toBe(0);
    expect(
      (
        await pool.query("SELECT snapshot FROM outfit_library_events WHERE resource_id=$1", [
          value.use.useId,
        ])
      ).rows[0]?.snapshot,
    ).toMatchObject({ selectionReasons: ["future_reserved"] });
    const changed = await app.inject({
      method: "PUT",
      url: selectionUrl,
      headers,
      payload: { ...payload, reason: "另一项意图" },
    });
    expect(changed.statusCode).toBe(409);
    const stale = await app.inject({
      method: "PUT",
      url: selectionUrl,
      headers: writeHeaders("select-library-stale-http", String(read.headers.etag)),
      payload,
    });
    expect(stale.statusCode).toBe(412);
    expect(stale.headers.etag).toBe(first.headers.etag);
  });

  it("revalidates recent-use and paused-image rules without leaving partial reservations", async () => {
    const read = await app.inject({ method: "GET", url: selectionUrl, headers: baseHeaders });
    const payload = {
      planVersion: plan.planVersion,
      assetId: image.assetId,
      allowRecentReuse: false,
      reason: "重新检查条件",
    };
    const count = (await pool.query("SELECT count(*)::integer AS n FROM daily_outfit_uses")).rows[0]
      ?.n;
    const recent = await app.inject({
      method: "PUT",
      url: selectionUrl,
      headers: writeHeaders("select-library-recent-http", String(read.headers.etag)),
      payload,
    });
    expect(recent.statusCode).toBe(422);
    expect(recent.json()).toMatchObject({ error: { details: { reasons: ["future_reserved"] } } });
    const current = await library.getImage(image.assetId);
    if (current.kind !== "ok" || current.value.profile === null) throw new Error("Missing image");
    await library.saveImage(
      image.assetId,
      {
        definition: current.value.profile.definition,
        confirmed: true,
        reuseEnabled: false,
        reason: "暂停复用",
      },
      {
        actorId: principal.accountId,
        requestId: "outfit-write-pause-test",
        occurredAt: instant.toISOString(),
        idempotencyKey: "outfit-write-pause-image",
        ifMatch: current.etag!,
      },
    );
    const paused = await app.inject({
      method: "PUT",
      url: selectionUrl,
      headers: writeHeaders("select-library-paused-http", String(read.headers.etag)),
      payload: { ...payload, allowRecentReuse: true },
    });
    expect(paused.statusCode).toBe(422);
    expect(paused.json()).toMatchObject({
      error: { details: { reasons: expect.arrayContaining(["reuse_disabled"]) } },
    });
    const generate = await app.inject({
      method: "PUT",
      url: selectionUrl,
      headers: writeHeaders("select-library-generation", String(read.headers.etag)),
      payload: { ...payload, assetId: null, allowRecentReuse: true },
    });
    expect(generate.statusCode).toBe(422);
    expect(generate.json()).toMatchObject({
      error: { details: { reasons: expect.arrayContaining(["generation_unconfigured"]) } },
    });
    expect(
      (await pool.query("SELECT count(*)::integer AS n FROM daily_outfit_uses")).rows[0]?.n,
    ).toBe(count);
    const latest = await app.inject({ method: "GET", url: selectionUrl, headers: baseHeaders });
    expect(latest.headers.etag).toBe(read.headers.etag);
  });

  it("replaces reservations without erasing history or losing the generation revision", async () => {
    const current = await library.getImage(image.assetId);
    if (current.kind !== "ok" || current.value.profile === null) throw new Error("Missing image");
    await library.saveImage(
      image.assetId,
      {
        definition: current.value.profile.definition,
        confirmed: true,
        reuseEnabled: true,
        reason: "恢复选用",
      },
      {
        actorId: principal.accountId,
        requestId: "outfit-resume-write-test",
        occurredAt: instant.toISOString(),
        idempotencyKey: "outfit-resume-write-image",
        ifMatch: current.etag!,
      },
    );
    await pool.query(
      `INSERT INTO day_correction_image_jobs (job_id,correction_id,draft_id,fortune_date,image_slot,
      generation_revision,prompt_version,status,available_at,actor_id,reason,request_id,requested_at,created_at)
      VALUES ('outfit-old-job','outfit-selection-correction','outfit-selection-draft','2026-09-08',
      'required_alternative',4,'old-prompt','queued',$1,$2,'旧生图任务','outfit-old-job-request',$1,$1)`,
      [instant, principal.accountId],
    );
    await pool.query(
      `INSERT INTO day_correction_image_slot_currents (correction_id,draft_id,fortune_date,image_slot,
      current_job_id,generation_revision,updated_at) VALUES ('outfit-selection-correction','outfit-selection-draft',
      '2026-09-08','required_alternative','outfit-old-job',4,$1)`,
      [instant],
    );
    const read = await app.inject({ method: "GET", url: selectionUrl, headers: baseHeaders });
    const before = read.json<{ currentUse: { useId: string } }>().currentUse;
    const response = await app.inject({
      method: "PUT",
      url: selectionUrl,
      headers: writeHeaders("outfit-replace-reservation", String(read.headers.etag)),
      payload: {
        planVersion: plan.planVersion,
        assetId: image.assetId,
        allowRecentReuse: true,
        reason: "保留历史后重新选用",
      },
    });
    expect(response.statusCode, response.body).toBe(200);
    const value: unknown = response.json();
    if (!isOutfitSchema("DayOutfitSelectionResult", value))
      throw new Error("Invalid selection result");
    expect(value.use.useId).not.toBe(before.useId);
    expect(
      (
        await pool.query("SELECT status,revision FROM daily_outfit_uses WHERE use_id=$1", [
          before.useId,
        ])
      ).rows[0],
    ).toEqual({ status: "released", revision: "2" });
    expect(
      (
        await pool.query(
          "SELECT action FROM outfit_library_events WHERE resource_id=$1 ORDER BY resource_revision",
          [before.useId],
        )
      ).rows,
    ).toEqual([{ action: "use_reserved" }, { action: "use_released" }]);
    expect(
      (
        await pool.query(
          "SELECT count(*)::integer AS n FROM daily_outfit_uses WHERE draft_id='outfit-selection-draft' AND status='reserved'",
        )
      ).rows[0]?.n,
    ).toBe(1);
    expect(
      (
        await pool.query(
          "SELECT current_job_id,generation_revision FROM day_correction_image_slot_currents WHERE correction_id='outfit-selection-correction'",
        )
      ).rows[0],
    ).toEqual({ current_job_id: "outfit-old-job", generation_revision: "4" });
    expect(
      (
        await pool.query(
          "SELECT status,attempts,attempt_limit FROM day_correction_image_jobs WHERE job_id='outfit-old-job'",
        )
      ).rows[0],
    ).toEqual({ status: "failed", attempts: 0, attempt_limit: 3 });
  });

  it("serializes different dates so concurrent selections see each other's new reservation", async () => {
    const requests = [];
    for (const date of ["2026-10-01", "2026-10-02"]) {
      const draftId = `outfit-concurrent-${date}`;
      const correctionId = `correction-${date}`;
      const modules = new StructuredDailyContentGenerator().generate(date);
      modules.visual_and_rights = structuredClone(selectionModules.visual_and_rights);
      modules.poster_consistency = structuredClone(selectionModules.poster_consistency);
      await pool.query("INSERT INTO content_lifecycle_days (fortune_date) VALUES ($1)", [date]);
      await pool.query(
        `INSERT INTO content_drafts (draft_id,fortune_date,draft_revision,modules,created_at,updated_at)
        VALUES ($1,$2,1,$3::jsonb,$4,$4)`,
        [draftId, date, JSON.stringify(modules), instant],
      );
      await pool.query(
        `INSERT INTO content_drafts (draft_id,fortune_date,draft_revision,modules,created_at,updated_at)
        SELECT $2,fortune_date,1,modules,created_at,updated_at FROM content_drafts WHERE draft_id=$1`,
        [draftId, `${draftId}-source`],
      );
      await pool.query(
        `INSERT INTO day_corrections (correction_id,fortune_date,draft_id,source_draft_id,baseline_lifecycle_revision,
        correction_revision,status,created_at,updated_at) VALUES ($1,$2,$3,$4,0,1,'open',$5,$5)`,
        [correctionId, date, draftId, `${draftId}-source`, instant],
      );
      const url = `/admin/api/v1/day-corrections/${correctionId}/outfits/required_alternative`;
      const read = await app.inject({ method: "GET", url, headers: baseHeaders });
      requests.push({
        url,
        headers: writeHeaders(`concurrent-outfit-${date}`, String(read.headers.etag)),
        payload: {
          planVersion: plan.planVersion,
          assetId: image.assetId,
          allowRecentReuse: false,
          reason: "并发日期选择",
        },
      });
    }
    const results = await Promise.all(
      requests.map((request) => app.inject({ method: "PUT", ...request })),
    );
    expect(
      results.map((result) => result.statusCode).sort(),
      results.map((result) => result.body).join("\n"),
    ).toEqual([200, 422]);
    const rejected = results.find((result) => result.statusCode === 422)!;
    expect(rejected.json().error.details.reasons).toEqual(
      expect.arrayContaining([expect.stringMatching(/recently_used|future_reserved/u)]),
    );
    expect(
      (
        await pool.query(
          "SELECT count(*)::integer AS n FROM daily_outfit_uses WHERE fortune_date IN ('2026-10-01','2026-10-02') AND status='reserved'",
        )
      ).rows[0]?.n,
    ).toBe(1);
  });

  it("rolls the empty checkpoint migration down and up without changing existing library records", async () => {
    const before = (await pool.query("SELECT count(*)::integer AS n FROM daily_outfit_uses"))
      .rows[0]?.n;
    const { runner } = await import("node-pg-migrate");
    const options = {
      databaseUrl: databaseUrl!,
      dir: resolve(process.cwd(), "migrations"),
      migrationsTable: "pgmigrations",
      log: () => undefined,
    };
    // The test targets 000021, even after newer migrations are added. Restore
    // the full schema on failure so one assertion cannot corrupt later cases.
    const count = (
      await pool.query<{ count: number }>(
        "SELECT count(*)::integer AS count FROM pgmigrations WHERE name >= '000021_'",
      )
    ).rows[0]!.count;
    expect(count).toBeGreaterThan(0);
    try {
      await runner({ ...options, direction: "down", count });
      expect(
        (await pool.query("SELECT to_regclass('outfit_generation_checkpoints') AS table_name"))
          .rows[0]?.table_name,
      ).toBeNull();
    } finally {
      await runner({ ...options, direction: "up" });
    }
    expect(
      (await pool.query("SELECT count(*)::integer AS n FROM daily_outfit_uses")).rows[0]?.n,
    ).toBe(before);
  });

  it("durably checkpoints generation before a call, recovers uploaded bytes, and keeps immutable evidence", async () => {
    await pool.query(
      `INSERT INTO content_drafts(draft_id,fortune_date,draft_revision,modules,created_at,updated_at)
      VALUES('outfit-future-source','2026-09-10',1,'{}',$1,$1)`,
      [instant],
    );
    await pool.query(
      `INSERT INTO day_corrections(correction_id,fortune_date,draft_id,source_draft_id,
      baseline_lifecycle_revision,correction_revision,status,created_at,updated_at)
      VALUES('outfit-future-correction','2026-09-10','outfit-future-draft','outfit-future-source',0,1,'open',$1,$1)`,
      [instant],
    );
    await pool.query(
      `INSERT INTO day_correction_image_jobs(job_id,correction_id,draft_id,fortune_date,image_slot,
      generation_revision,prompt_version,status,available_at,actor_id,reason,request_id,requested_at,created_at,outfit_use_id,outfit_selection_snapshot)
      VALUES('outfit-checkpoint-job','outfit-future-correction','outfit-future-draft','2026-09-10','required_alternative',1,
      'five-outfit-plan-v1','queued',$1,'operator','生成检查点测试','outfit-checkpoint-request',$1,$1,'outfit-future-use','{}')`,
      [instant],
    );
    await pool.query(
      `INSERT INTO day_correction_image_slot_currents(correction_id,draft_id,fortune_date,image_slot,
      current_job_id,generation_revision,updated_at) VALUES('outfit-future-correction','outfit-future-draft','2026-09-10',
      'required_alternative','outfit-checkpoint-job',1,$1)`,
      [instant],
    );
    const jobs = new PostgresDayCorrectionImageJobStore(pool);
    const claimed = await jobs.claimNext({
      attemptToken: "checkpoint-attempt",
      claimedAt: instant.toISOString(),
      leaseExpiresAt: new Date(instant.getTime() + 60000).toISOString(),
      workerId: "checkpoint-worker",
    });
    expect(claimed).toMatchObject({
      outfitUseId: "outfit-future-use",
      jobId: "outfit-checkpoint-job",
    });
    const checkpoint = new PostgresOutfitGenerationCheckpoints(pool);
    expect(await checkpoint.plan("outfit-future-use")).toEqual(plan);
    const intent = {
      useId: "outfit-future-use",
      jobId: "outfit-checkpoint-job",
      prompt: "固定方案测试提示词",
      startedAt: instant.toISOString(),
    };
    expect(await checkpoint.begin(intent)).toEqual({ kind: "generate" });
    // A restarted process cannot infer whether the first remote request finished.
    expect(await new PostgresOutfitGenerationCheckpoints(pool).begin(intent)).toEqual({
      kind: "unknown",
    });
    const bytes = Buffer.from("saved provider output");
    const sha = createHash("sha256").update(bytes).digest("hex");
    const generatedAt = new Date(instant.getTime() + 1000).toISOString();
    await checkpoint.save({
      ...intent,
      image: {
        bytes,
        declaredMediaType: "image/png",
        model: "test-image-provider",
        reproductionReference: "test-provider-receipt",
      },
      generatedAt,
    });
    const restored = await new PostgresOutfitGenerationCheckpoints(pool).begin(intent);
    expect(restored).toMatchObject({
      kind: "ready",
      generatedAt,
      image: {
        bytes,
        model: "test-image-provider",
        reproductionReference: "test-provider-receipt",
      },
    });
    await expect(checkpoint.stored({ ...intent, assetId: "library-image-a" })).rejects.toThrow(
      /does not match/u,
    );
    const asset = { ...approvedAsset("checkpoint-generated-asset"), sha256: sha };
    await pool.query(
      `INSERT INTO daily_image_assets(asset_id,storage_key,sha256,asset_json,uploaded_at)
      VALUES($1,$2,$3,$4::jsonb,$5)`,
      [asset.assetId, `${sha.slice(0, 2)}/${sha}.png`, sha, JSON.stringify(asset), instant],
    );
    await expect(checkpoint.stored({ ...intent, assetId: asset.assetId })).rejects.toThrow(
      /does not match/u,
    );
    await pool.query(
      `INSERT INTO draft_image_candidates(draft_id,asset_id,fortune_date,image_slot,review_locked,uploaded_at)
      VALUES('outfit-future-draft',$1,'2026-09-10','required_alternative',false,$2)`,
      [asset.assetId, instant],
    );
    await checkpoint.stored({ ...intent, assetId: asset.assetId });
    await checkpoint.stored({ ...intent, assetId: asset.assetId });
    expect(await checkpoint.begin(intent)).toEqual({ kind: "stored", assetId: asset.assetId });
    expect(
      (
        await pool.query(
          "SELECT state,image_bytes,sha256 FROM outfit_generation_checkpoints WHERE use_id=$1",
          [intent.useId],
        )
      ).rows[0],
    ).toEqual({ state: "stored", image_bytes: null, sha256: sha });
    await expect(
      pool.query("UPDATE outfit_generation_checkpoints SET prompt='changed'"),
    ).rejects.toThrow(/immutable/u);
    await expect(pool.query("TRUNCATE outfit_generation_checkpoints")).rejects.toThrow(
      /cannot be deleted/u,
    );
    const { runner } = await import("node-pg-migrate");
    const options = {
      databaseUrl: databaseUrl!,
      dir: resolve(process.cwd(), "migrations"),
      migrationsTable: "pgmigrations",
      log: () => undefined,
    };
    const count = (
      await pool.query<{ count: number }>(
        "SELECT count(*)::integer AS count FROM pgmigrations WHERE name >= '000022_'",
      )
    ).rows[0]!.count;
    expect(count).toBeGreaterThan(0);
    try {
      await expect(runner({ ...options, direction: "down", count })).rejects.toThrow(
        /Cannot roll back used outfit generation/u,
      );
    } finally {
      // Empty successors can be reverted before the protected migration fails.
      await runner({ ...options, direction: "up" });
    }
    await jobs.recordFailure({
      attemptToken: "checkpoint-attempt",
      workerId: "checkpoint-worker",
      jobId: "outfit-checkpoint-job",
      error: "检查点夹具已结束",
      terminal: true,
      failedAt: instant.toISOString(),
      retryAt: instant.toISOString(),
    });
  });

  async function correctionFixture(date: string, suffix: string, withImages = true) {
    generationAvailable = true;
    const draftId = `generation-draft-${suffix}`;
    const correctionId = `generation-correction-${suffix}`;
    const modules = new StructuredDailyContentGenerator().generate(date);
    if (withImages) {
      modules.visual_and_rights = structuredClone(selectionModules.visual_and_rights);
      modules.poster_consistency = structuredClone(selectionModules.poster_consistency);
    }
    await pool.query("INSERT INTO content_lifecycle_days(fortune_date) VALUES($1)", [date]);
    for (const id of [draftId, `${draftId}-source`])
      await pool.query(
        `INSERT INTO content_drafts(draft_id,fortune_date,draft_revision,modules,created_at,updated_at)
      VALUES($1,$2,1,$3::jsonb,$4,$4)`,
        [id, date, JSON.stringify(modules), instant],
      );
    await pool.query(
      `INSERT INTO day_corrections(correction_id,fortune_date,draft_id,source_draft_id,baseline_lifecycle_revision,
      correction_revision,status,created_at,updated_at) VALUES($1,$2,$3,$4,0,1,'open',$5,$5)`,
      [correctionId, date, draftId, `${draftId}-source`, instant],
    );
    for (const look of modules.visual_and_rights?.looks ?? []) {
      await pool.query(
        `INSERT INTO draft_image_candidates(draft_id,asset_id,fortune_date,image_slot,review_locked,uploaded_at)
        VALUES($1,$2,$3,$4,true,$5)`,
        [draftId, look.coverAssetId, date, look.imageSlot, instant],
      );
      await pool.query(
        `INSERT INTO draft_image_slot_selections(draft_id,image_slot,asset_id,selection_revision,selection_source,
        source_job_id,actor_id,reason,request_id,selected_at) VALUES($1,$2,$3,1,'version_copy',NULL,'operator','复制日期内容','generation-fixture-copy',$4)`,
        [draftId, look.imageSlot, look.coverAssetId, instant],
      );
    }
    return {
      draftId,
      correctionId,
      url: `/admin/api/v1/day-corrections/${correctionId}/outfits/required_alternative`,
    };
  }

  async function generationHarness(seed: number, onGenerate?: () => Promise<void>) {
    generatedDirectory ??= await mkdtemp(resolve(tmpdir(), "five-outfit-generation-"));
    const store = new PostgresContentLifecycleStore(pool);
    const binary = new LocalBinaryImageAssetStore(generatedDirectory);
    const clock = { now: () => new Date(instant) };
    const assets = new DailyImageAssetService(
      store,
      binary,
      clock,
      undefined,
      "https://assets.example.test/daily-images/",
    );
    let count = 0;
    const generate = vi.fn<ImageGenerator["generate"]>(async () => {
      count++;
      await onGenerate?.();
      const bytes = await sharp({
        create: {
          width: 800,
          height: 1000,
          channels: 3,
          background: { r: seed + count, g: 60, b: 110 },
        },
      })
        .png()
        .toBuffer();
      return {
        bytes,
        declaredMediaType: "image/png",
        model: "fixture-image-provider",
        reproductionReference: `fixture-receipt-${seed}-${count}`,
      };
    });
    const worker = new DayCorrectionImageWorker(
      new PostgresDayCorrectionImageJobStore(pool),
      { generate },
      new DailyImageCandidateUploader(assets, clock),
      clock,
      new PostgresOutfitGenerationCheckpoints(pool),
    );
    const lifecycle = new ContentLifecycleService(store, clock);
    const freeze = async (draftId: string, key: string) => {
      const draft = await store.findDraft(draftId);
      if (draft === null) throw new Error("Missing generated draft");
      return lifecycle.submitCorrectionDraft({
        draftId,
        expectedDraftRevision: draft.draftRevision,
        actorId: principal.accountId,
        requestId: `freeze-${key}`,
        idempotencyKey: key,
      });
    };
    return { worker, generate, store, binary, freeze };
  }

  it("dispatches a fixed plan once, waits before freezing, and selects its generated image and copy together", async () => {
    const target = await correctionFixture("2026-11-07", "complete");
    const h = await generationHarness(30);
    const before = await app.inject({ method: "GET", url: target.url, headers: baseHeaders });
    const payload = {
      planVersion: plan.planVersion,
      assetId: null,
      allowRecentReuse: false,
      reason: "按选定方案准备图片",
    };
    const headers = writeHeaders("generation-dispatch-complete", String(before.headers.etag));
    const [first, repeat] = await Promise.all([
      app.inject({ method: "PUT", url: target.url, headers, payload }),
      app.inject({ method: "PUT", url: target.url, headers, payload }),
    ]);
    expect(first.statusCode, first.body).toBe(202);
    expect(repeat.json()).toEqual(first.json());
    const chosen: unknown = first.json();
    if (!isOutfitSchema("DayOutfitSelectionResult", chosen))
      throw new Error("Invalid dispatch response");
    expect(chosen.use).toMatchObject({ origin: "generated", status: "reserved", assetId: null });
    const legacy = await new PostgresDayCorrectionImageJobStore(pool).requestGeneration({
      actorId: principal.accountId,
      correctionId: target.correctionId,
      expectedRevision: {
        correctionRevision: chosen.correctionRevision,
        draftRevision: chosen.draftRevision,
      },
      idempotencyKey: "legacy-cannot-replace-plan",
      imageSlot: "required_alternative",
      jobId: "legacy-unbound-job",
      promptVersion: "five-outfit-model-v1",
      reason: "通用生图不能替代固定方案",
      requestId: "legacy-plan-protection",
      requestHash: "a".repeat(64),
      requestedAt: instant.toISOString(),
    });
    expect(legacy).toEqual({ kind: "invalid_state" });
    expect(
      (
        await pool.query(
          "SELECT outfit_use_id,prompt_version FROM day_correction_image_jobs WHERE job_id=$1",
          [chosen.generationJobId],
        )
      ).rows[0],
    ).toEqual({ outfit_use_id: chosen.use.useId, prompt_version: "five-outfit-plan-v1" });
    expect(await h.freeze(target.draftId, "generation-freeze-pending")).toEqual({
      kind: "invalid_state",
    });
    expect(await h.worker.runOne()).toBe("generated");
    expect(h.generate).toHaveBeenCalledOnce();
    expect(h.generate.mock.calls[0]![0].prompt).toContain("宽松衬衫：黑色（主色）");
    const selected = await app.inject({ method: "GET", url: target.url, headers: baseHeaders });
    const view: unknown = selected.json();
    if (!isOutfitSchema("DayOutfitSelection", view) || view.currentUse === null)
      throw new Error("Missing generated selection");
    expect(view.currentUse).toMatchObject({
      origin: "generated",
      status: "reserved",
      profileRevision: null,
    });
    const draft = await h.store.findDraft(target.draftId);
    expect(
      draft?.modules.visual_and_rights?.looks.find(
        (look) => look.imageSlot === "required_alternative",
      ),
    ).toMatchObject({
      coverAssetId: view.currentUse.assetId,
      title: plan.definition.name,
      items: [{ colorCode: "black" }, { colorCode: "white" }],
    });
    const profile = await library.getImage(view.currentUse.assetId!);
    expect(profile).toMatchObject({
      kind: "ok",
      value: { profile: null, reuseEligibility: { eligible: false } },
    });
    const row = (
      await pool.query<{ storage_key: string; sha256: string }>(
        "SELECT storage_key,sha256 FROM daily_image_assets WHERE asset_id=$1",
        [view.currentUse.assetId],
      )
    ).rows[0]!;
    const bytes = await h.binary.read(row.storage_key);
    expect(bytes).not.toBeNull();
    expect(createHash("sha256").update(bytes!).digest("hex")).toBe(row.sha256);
    const frozen = await h.freeze(target.draftId, "generation-freeze-complete");
    expect(frozen.kind).toBe("submitted");
    if (frozen.kind !== "submitted") throw new Error("Generated content did not freeze");
    const version = await h.store.readVersionView(frozen.result.contentVersion);
    expect(
      version?.version.snapshot.visual_and_rights?.looks.find(
        (look) => look.imageSlot === "required_alternative",
      )?.coverAssetId,
    ).toBe(view.currentUse.assetId);
    expect(
      (
        await pool.query(
          "SELECT count(*)::integer AS n FROM day_correction_image_jobs WHERE correction_id=$1",
          [target.correctionId],
        )
      ).rows[0]?.n,
    ).toBe(1);
  });

  it("keeps a later operator edit and allows explicit adoption of the owned pending-review result", async () => {
    const target = await correctionFixture("2026-11-06", "changed");
    let changed = false;
    const h = await generationHarness(65, async () => {
      if (changed) return;
      changed = true;
      await pool.query(
        `UPDATE content_drafts SET draft_revision=draft_revision+1,
        modules=jsonb_set(modules,'{visual_and_rights,looks,1,title}','"维护者后续修改"') WHERE draft_id=$1`,
        [target.draftId],
      );
    });
    const read = await app.inject({ method: "GET", url: target.url, headers: baseHeaders });
    const request = await app.inject({
      method: "PUT",
      url: target.url,
      headers: writeHeaders("generation-dispatch-changed", String(read.headers.etag)),
      payload: {
        planVersion: plan.planVersion,
        assetId: null,
        allowRecentReuse: true,
        reason: "准备替代图片",
      },
    });
    expect(request.statusCode, request.body).toBe(202);
    expect(await h.worker.runOne()).toBe("retrying");
    instant.setTime(instant.getTime() + 61_000);
    expect(await h.worker.runOne()).toBe("generated_stale");
    expect(h.generate).toHaveBeenCalledOnce();
    const draft = await h.store.findDraft(target.draftId);
    expect(draft?.modules.visual_and_rights?.looks[1]?.title).toBe("维护者后续修改");
    expect(await h.freeze(target.draftId, "generation-freeze-stale")).toEqual({
      kind: "invalid_state",
    });
    const current = await app.inject({ method: "GET", url: target.url, headers: baseHeaders });
    const view: unknown = current.json();
    if (!isOutfitSchema("DayOutfitSelection", view) || view.currentUse === null)
      throw new Error("Missing retained result");
    expect(view.currentUse.status).toBe("replacement_required");
    expect(
      view.candidates.find((candidate) => candidate.assetId === view.currentUse?.assetId),
    ).toMatchObject({ hardEligible: true });
    const adopted = await app.inject({
      method: "PUT",
      url: target.url,
      headers: writeHeaders("generation-adopt-result", String(current.headers.etag)),
      payload: {
        planVersion: plan.planVersion,
        assetId: view.currentUse.assetId,
        allowRecentReuse: true,
        reason: "明确采用结果，并改回这套方案的文案",
      },
    });
    expect(adopted.statusCode, adopted.body).toBe(200);
    expect(
      (await h.store.findDraft(target.draftId))?.modules.visual_and_rights?.looks[1]?.title,
    ).toBe(plan.definition.name);
    expect((await h.freeze(target.draftId, "generation-freeze-adopted")).kind).toBe("submitted");
    expect(h.generate).toHaveBeenCalledOnce();
  });

  it("prepares an initial empty visual from both fixed plans without generating the optional slot", async () => {
    const seed = (
      await pool.query<{ template_id: string }>(
        "SELECT template_id FROM outfit_templates WHERE working_definition->>'familyId'='shirt_straight'",
      )
    ).rows[0]!;
    const template = await library.getTemplate(seed.template_id);
    if (template.kind !== "ok" || template.value.selectedVersion === null)
      throw new Error("Missing seed version");
    const {
      formulaKinds: _kinds,
      parts,
      ...definition
    } = template.value.selectedVersion.definition;
    void _kinds;
    const mono = await library.createPlan(
      {
        templateVersion: template.value.selectedVersion.templateVersion,
        definition: {
          ...definition,
          formulaKind: "mono",
          parts: parts.map(({ colorRole, ...part }) => ({
            ...part,
            colors: [{ colorCode: "black", role: colorRole }],
          })),
        },
        reason: "准备初始主方案",
      },
      {
        actorId: principal.accountId,
        requestId: "generation-create-mono",
        occurredAt: instant.toISOString(),
        idempotencyKey: "generation-create-mono-plan",
      },
    );
    if (mono.kind !== "ok") throw new Error("Mono plan was rejected");
    const target = await correctionFixture("2026-11-19", "initial", false);
    const h = await generationHarness(100);
    for (const [slot, planVersion] of [
      ["required_primary", mono.value.planVersion],
      ["required_alternative", plan.planVersion],
    ]) {
      const url = target.url.replace("required_alternative", slot!);
      const read = await app.inject({ method: "GET", url, headers: baseHeaders });
      const response = await app.inject({
        method: "PUT",
        url,
        headers: writeHeaders(`generation-initial-${slot}`, String(read.headers.etag)),
        payload: { planVersion, assetId: null, allowRecentReuse: true, reason: "准备初始两套穿搭" },
      });
      expect(response.statusCode, response.body).toBe(202);
    }
    expect(await h.worker.runOne()).toBe("generated");
    expect(await h.freeze(target.draftId, "generation-freeze-one-ready")).toEqual({
      kind: "invalid_state",
    });
    expect(await h.worker.runOne()).toBe("generated");
    expect(h.generate).toHaveBeenCalledTimes(2);
    const draft = await h.store.findDraft(target.draftId);
    expect(draft?.modules.visual_and_rights?.looks).toHaveLength(2);
    expect(
      draft?.modules.visual_and_rights?.looks.find((look) => look.imageSlot === "required_primary")
        ?.items,
    ).toHaveLength(parts.length);
    expect((await h.freeze(target.draftId, "generation-freeze-both-ready")).kind).toBe("submitted");
    expect(
      (
        await pool.query(
          "SELECT count(*)::integer AS n FROM day_correction_image_jobs WHERE correction_id=$1 AND image_slot='optional'",
          [target.correctionId],
        )
      ).rows[0]?.n,
    ).toBe(0);
  });

  async function releaseInput(date: string, key: string) {
    const projection = (
      await pool.query<{ active_content_version: string | null; lifecycle_revision: string }>(
        "SELECT active_content_version,lifecycle_revision FROM content_lifecycle_days WHERE fortune_date=$1",
        [date],
      )
    ).rows[0]!;
    return {
      actorId: principal.accountId,
      expectedActiveContentVersion: projection.active_content_version,
      expectedLifecycleRevision: Number(projection.lifecycle_revision),
      idempotencyKey: key,
      requestId: key,
      reason: "图库生命周期验证",
    };
  }

  it("binds frozen plans, releases cancelled schedules, and records publication once", async () => {
    const date = "2026-11-07";
    const draftId = "generation-draft-complete";
    const version = (
      await pool.query<{ submitted_content_version: string }>(
        "SELECT submitted_content_version FROM content_drafts WHERE draft_id=$1",
        [draftId],
      )
    ).rows[0]!.submitted_content_version;
    const original = (
      await pool.query<{
        use_id: string;
        asset_id: string;
        status: string;
        used_at: Date | null;
        content_version: string;
      }>(
        "SELECT use_id,asset_id,status,used_at,content_version FROM daily_outfit_uses WHERE draft_id=$1 AND image_slot='required_alternative' AND status='reserved'",
        [draftId],
      )
    ).rows[0]!;
    expect(original).toMatchObject({ content_version: version, status: "reserved", used_at: null });
    expect(await library.getImage(original.asset_id)).toMatchObject({
      kind: "ok",
      value: { lastUsedDate: null },
    });
    let now = new Date("2026-11-05T00:00:00Z");
    const release = new ContentReleaseService(new PostgresContentReleaseStore(pool), {
      now: () => new Date(now),
    });
    const scheduled = await release.schedule({
      ...(await releaseInput(date, "outfit-first-schedule")),
      contentVersion: version,
      effectiveFrom: "2026-11-06T18:00:00+08:00",
    });
    expect(scheduled.kind).toBe("applied");
    expect(await library.getImage(original.asset_id)).toMatchObject({
      kind: "ok",
      value: { lastUsedDate: null, reservedDates: [date] },
    });
    expect(
      (
        await release.cancelSchedule({
          ...(await releaseInput(date, "outfit-cancel-schedule")),
          contentVersion: version,
        })
      ).kind,
    ).toBe("applied");
    expect(
      (
        await pool.query("SELECT status,used_at FROM daily_outfit_uses WHERE use_id=$1", [
          original.use_id,
        ])
      ).rows[0],
    ).toEqual({ status: "released", used_at: null });
    expect(await library.getImage(original.asset_id)).toMatchObject({
      kind: "ok",
      value: { reservedDates: [] },
    });
    expect(
      (
        await release.schedule({
          ...(await releaseInput(date, "outfit-second-schedule")),
          contentVersion: version,
          effectiveFrom: "2026-11-06T18:00:00+08:00",
        })
      ).kind,
    ).toBe("applied");
    const reserved = (
      await pool.query<{ use_id: string }>(
        "SELECT use_id FROM daily_outfit_uses WHERE content_version=$1 AND image_slot='required_alternative' AND status='reserved'",
        [version],
      )
    ).rows[0]!;
    expect(reserved.use_id).not.toBe(original.use_id);
    now = new Date("2026-11-06T12:00:00Z");
    const input = { ...(await releaseInput(date, "outfit-publish-once")), contentVersion: version };
    expect((await release.publish(input)).kind).toBe("applied");
    const events = (
      await pool.query(
        "SELECT count(*)::integer AS n FROM outfit_library_events WHERE action='use_published'",
      )
    ).rows[0]?.n;
    expect((await release.publish(input)).kind).toBe("existing");
    expect(
      (
        await pool.query(
          "SELECT count(*)::integer AS n FROM outfit_library_events WHERE action='use_published'",
        )
      ).rows[0]?.n,
    ).toBe(events);
    expect(await library.getImage(original.asset_id)).toMatchObject({
      kind: "ok",
      value: { lastUsedDate: date, reservedDates: [] },
    });
    const usage = await library.list("uses", { fortuneDate: date, status: "published" });
    expect(usage).toMatchObject({
      kind: "ok",
      value: {
        items: expect.arrayContaining([
          expect.objectContaining({
            assetId: original.asset_id,
            publishedAssetIds: [original.asset_id],
          }),
        ]),
      },
    });
    const view = await new PostgresContentLifecycleStore(pool).readVersionView(version);
    expect(view?.imageSet).not.toBeNull();
    const published = projectPublishedDailyContent(view!.version, view!.imageSet!);
    expect(
      published?.looks
        .find((look) => look.coverImage.assetId === original.asset_id)
        ?.items.map((item) => item.colorCode),
    ).toEqual(["black", "white"]);
  });

  it("copies plan provenance into a new draft, releases the replaced version and restores without erasing history", async () => {
    const date = "2026-11-07";
    const prior = (
      await pool.query<{ active_content_version: string }>(
        "SELECT active_content_version FROM content_lifecycle_days WHERE fortune_date=$1",
        [date],
      )
    ).rows[0]!.active_content_version;
    const now = new Date("2026-11-06T13:00:00Z");
    const store = new PostgresContentLifecycleStore(pool);
    const lifecycle = new ContentLifecycleService(store, { now: () => new Date(now) });
    const copy = await lifecycle.createDraft({
      actorId: principal.accountId,
      copyFromContentVersion: prior,
      fortuneDate: date,
      requestId: "outfit-version-copy",
    });
    if (copy.kind !== "created") throw new Error("Failed to copy the published plan");
    const copied = (
      await pool.query<{
        plan_version: string | null;
        content_version: string | null;
        used_at: Date | null;
      }>("SELECT plan_version,content_version,used_at FROM daily_outfit_uses WHERE draft_id=$1", [
        copy.draft.draftId,
      ])
    ).rows;
    expect(copied).toContainEqual({
      plan_version: plan.planVersion,
      content_version: null,
      used_at: null,
    });
    const frozen = await lifecycle.submitCorrectionDraft({
      actorId: principal.accountId,
      draftId: copy.draft.draftId,
      expectedDraftRevision: copy.draft.draftRevision,
      idempotencyKey: "outfit-copy-freeze",
      requestId: "outfit-copy-freeze",
    });
    if (frozen.kind !== "submitted") throw new Error("Failed to freeze copied plan");
    const release = new ContentReleaseService(new PostgresContentReleaseStore(pool), {
      now: () => new Date(now),
    });
    expect(
      (
        await release.publish({
          ...(await releaseInput(date, "outfit-publish-replacement")),
          contentVersion: frozen.result.contentVersion,
        })
      ).kind,
    ).toBe("applied");
    const old = (
      await pool.query<{ status: string; used_at: Date | null }>(
        "SELECT status,used_at FROM daily_outfit_uses WHERE content_version=$1",
        [prior],
      )
    ).rows;
    expect(old.every((use) => use.status === "released")).toBe(true);
    expect(old.some((use) => use.used_at !== null)).toBe(true);
    // This test supplies an independent all-passed preflight result for restoring
    // the synthetic fixture. Real restore still invokes the production evaluator.
    const restore = new ContentReleaseService(
      new PostgresContentReleaseStore(pool),
      { now: () => new Date(now) },
      undefined,
      () => [],
    );
    expect(
      (
        await restore.rollback({
          ...(await releaseInput(date, "outfit-restore-prior")),
          fortuneDate: date,
          targetContentVersion: prior,
        })
      ).kind,
    ).toBe("applied");
    expect(
      (
        await pool.query(
          "SELECT count(*)::integer AS n FROM daily_outfit_uses WHERE content_version=$1 AND status='published'",
          [prior],
        )
      ).rows[0]?.n,
    ).toBe(2);
    expect(
      (
        await pool.query(
          "SELECT count(*)::integer AS n FROM outfit_library_events WHERE action='use_released' AND snapshot->>'contentVersion'=$1",
          [prior],
        )
      ).rows[0]?.n,
    ).toBeGreaterThan(0);
  });

  it("counts the delivered fallback rather than a selected original that was never published", async () => {
    const date = "2026-11-06";
    const draftId = "generation-draft-changed";
    const version = (
      await pool.query<{ submitted_content_version: string }>(
        "SELECT submitted_content_version FROM content_drafts WHERE draft_id=$1",
        [draftId],
      )
    ).rows[0]!.submitted_content_version;
    const row = (
      await pool.query<{ asset_id: string }>(
        "SELECT asset_id FROM daily_outfit_uses WHERE content_version=$1 AND image_slot='required_alternative' AND status='reserved'",
        [version],
      )
    ).rows[0]!;
    const store = new PostgresContentLifecycleStore(pool);
    const images = new DailyImageAssetService(
      store,
      new LocalBinaryImageAssetStore(generatedDirectory!),
      { now: () => new Date("2026-11-05T11:00:00Z") },
    );
    const before = await releaseInput(date, "outfit-withdraw-before-publish");
    expect(
      (
        await images.withdrawVersionAsset({
          actorId: principal.accountId,
          assetId: row.asset_id,
          contentVersion: version,
          expectedActiveContentVersion: null,
          expectedLifecycleRevision: before.expectedLifecycleRevision,
          idempotencyKey: before.idempotencyKey,
          requestId: before.requestId,
          reason: "测试发布前改用备用图",
        })
      ).kind,
    ).toBe("withdrawn");
    expect(
      (
        await pool.query(
          "SELECT status FROM daily_outfit_uses WHERE content_version=$1 AND image_slot='required_alternative' AND status<>'released'",
          [version],
        )
      ).rows[0]?.status,
    ).toBe("replacement_required");
    const release = new ContentReleaseService(new PostgresContentReleaseStore(pool), {
      now: () => new Date("2026-11-05T12:00:00Z"),
    });
    expect(
      (
        await release.publish({
          ...(await releaseInput(date, "outfit-publish-fallback")),
          contentVersion: version,
        })
      ).kind,
    ).toBe("applied");
    const view = await store.readVersionView(version);
    const served = view!.imageSet!.slots.find(
      (slot) => slot.imageSlot === "required_alternative",
    )!.servedCoverAssetId!;
    expect(served).not.toBe(row.asset_id);
    expect(await library.getImage(row.asset_id)).toMatchObject({
      kind: "ok",
      value: { lastUsedDate: null },
    });
    const uses = await library.list("uses", {
      fortuneDate: date,
      status: "published",
      assetId: served,
    });
    expect(uses).toMatchObject({
      kind: "ok",
      value: {
        items: expect.arrayContaining([
          expect.objectContaining({ assetId: row.asset_id, publishedAssetIds: [served] }),
        ]),
      },
    });
  });

  it("retains reservations across a scheduled worker retry and publishes them with the eventual version", async () => {
    const date = "2026-11-19";
    const version = (
      await pool.query<{ submitted_content_version: string }>(
        "SELECT submitted_content_version FROM content_drafts WHERE draft_id='generation-draft-initial'",
      )
    ).rows[0]!.submitted_content_version;
    let now = new Date("2026-11-18T09:00:00Z");
    const store = new PostgresContentReleaseStore(pool);
    const release = new ContentReleaseService(store, { now: () => new Date(now) });
    expect(
      (
        await release.schedule({
          ...(await releaseInput(date, "outfit-worker-schedule")),
          contentVersion: version,
          effectiveFrom: "2026-11-18T18:00:00+08:00",
        })
      ).kind,
    ).toBe("applied");
    now = new Date("2026-11-18T10:00:00Z");
    const claimed = await store.claimNextScheduleTask({
      attemptToken: "outfit-first-attempt",
      claimedAt: now.toISOString(),
      leaseExpiresAt: new Date(now.getTime() + 60000).toISOString(),
      workerId: "outfit-schedule-worker",
    });
    expect(claimed?.contentVersion).toBe(version);
    const before = (
      await pool.query(
        "SELECT use_id,status,used_at FROM daily_outfit_uses WHERE content_version=$1 AND status='reserved' ORDER BY use_id",
        [version],
      )
    ).rows;
    expect(before).toHaveLength(2);
    const retryAt = new Date(now.getTime() + 60000).toISOString();
    await store.recordScheduleTaskFailure({
      attemptToken: "outfit-first-attempt",
      auditEventId: "outfit-retry-audit",
      auditIdempotencyKey: "outfit-retry-audit-key",
      error: "短暂存储故障",
      failedAt: now.toISOString(),
      releaseEventId: "outfit-retry-release",
      retryAt,
      taskId: claimed!.taskId,
      workerId: "outfit-schedule-worker",
    });
    expect(
      (
        await pool.query(
          "SELECT use_id,status,used_at FROM daily_outfit_uses WHERE content_version=$1 AND status='reserved' ORDER BY use_id",
          [version],
        )
      ).rows,
    ).toEqual(before);
    now = new Date(retryAt);
    const retried = await store.claimNextScheduleTask({
      attemptToken: "outfit-second-attempt",
      claimedAt: now.toISOString(),
      leaseExpiresAt: new Date(now.getTime() + 60000).toISOString(),
      workerId: "outfit-schedule-worker",
    });
    expect(retried?.taskId).toBe(claimed?.taskId);
    expect(
      (
        await release.publishScheduledTask({
          attemptToken: "outfit-second-attempt",
          taskId: retried!.taskId,
          workerId: "outfit-schedule-worker",
        })
      ).kind,
    ).toBe("published");
    expect(
      (
        await pool.query(
          "SELECT count(*)::integer AS n FROM daily_outfit_uses WHERE content_version=$1 AND status='published'",
          [version],
        )
      ).rows[0]?.n,
    ).toBe(2);
  });

  it("records an active version's new fallback without forgetting its earlier original delivery", async () => {
    const date = "2026-11-07";
    const input = await releaseInput(date, "outfit-withdraw-active-original");
    const version = input.expectedActiveContentVersion!;
    const source = (
      await pool.query<{ asset_id: string }>(
        "SELECT asset_id FROM daily_outfit_uses WHERE content_version=$1 AND image_slot='required_alternative' AND status='published'",
        [version],
      )
    ).rows[0]!;
    const store = new PostgresContentLifecycleStore(pool);
    const images = new DailyImageAssetService(
      store,
      new LocalBinaryImageAssetStore(generatedDirectory!),
      { now: () => new Date("2026-11-06T14:00:00Z") },
    );
    expect(
      (
        await images.withdrawVersionAsset({
          ...input,
          assetId: source.asset_id,
          contentVersion: version,
        })
      ).kind,
    ).toBe("withdrawn");
    const view = await store.readVersionView(version);
    const fallback = view!.imageSet!.slots.find(
      (slot) => slot.imageSlot === "required_alternative",
    )!.servedCoverAssetId!;
    expect(fallback).not.toBe(source.asset_id);
    const history = await library.list("uses", {
      fortuneDate: date,
      status: "published",
      assetId: source.asset_id,
    });
    expect(history).toMatchObject({
      kind: "ok",
      value: {
        items: expect.arrayContaining([
          expect.objectContaining({
            assetId: source.asset_id,
            publishedAssetIds: expect.arrayContaining([source.asset_id, fallback]),
          }),
        ]),
      },
    });
    expect(await library.getImage(source.asset_id)).toMatchObject({
      kind: "ok",
      value: { lastUsedDate: date },
    });
  });

  it("keeps native image-review and unknown-legacy-plan constraints after the compatibility migration", async () => {
    const version = (
      await pool.query<{ submitted_content_version: string }>(
        "SELECT submitted_content_version FROM content_drafts WHERE draft_id='generation-draft-complete'",
      )
    ).rows[0]!.submitted_content_version;
    const insert = `INSERT INTO daily_outfit_uses(use_id,revision,fortune_date,draft_id,image_slot,plan_version,asset_id,
      content_version,origin,status,reason,created_at,updated_at) VALUES($1,1,'2026-11-07','generation-draft-complete','optional',$2,
      'library-image-a',$3,$4,'released','验证兼容迁移的边界',$5,$5)`;
    await expect(
      pool.query(insert, [
        "invalid-native-without-profile",
        plan.planVersion,
        version,
        "library",
        instant,
      ]),
    ).rejects.toThrow(/check3/u);
    await expect(
      pool.query(insert, [
        "invalid-legacy-invented-plan",
        plan.planVersion,
        version,
        "legacy_content",
        instant,
      ]),
    ).rejects.toThrow(/check4/u);
  });

  it("filters day-element cover colors across scan batches and binds pagination to both filters", async () => {
    const scope = "element_filter_test";
    for (let index = 0; index < 55; index += 1) {
      const id = `element-filter-${String(index).padStart(3, "0")}`;
      const original = approvedAsset(id);
      await pool.query(
        `INSERT INTO daily_image_assets(asset_id,storage_key,sha256,asset_json,uploaded_at)
         VALUES($1,$2,$3,$4::jsonb,$5)`,
        [id, `aa/${original.sha256}.png`, original.sha256, JSON.stringify(original), instant],
      );
      const current = await app.inject({
        method: "GET",
        url: `/admin/api/v1/outfit-images/${id}`,
        headers: baseHeaders,
      });
      const body = fixture("profileSave");
      if (!isOutfitSchema("SaveOutfitImageProfileRequest", body))
        throw new Error("Invalid profile fixture");
      body.confirmed = false;
      body.definition.planVersions = [];
      body.definition.scenario = { code: scope, label: "五行筛选验证" };
      // More than a query batch has the same color set in the wrong primary position.
      for (const part of body.definition.parts)
        for (const color of part.colors)
          color.colorCode =
            index < 52
              ? color.role === "primary"
                ? "white"
                : "black"
              : color.role === "primary"
                ? "black"
                : "white";
      const saved = await app.inject({
        method: "PUT",
        url: `/admin/api/v1/outfit-images/${id}`,
        headers: writeHeaders(`element-filter-create-${index}`, String(current.headers.etag)),
        payload: body,
      });
      expect(saved.statusCode).toBe(200);
    }
    const url = `/admin/api/v1/outfit-images?scenario=${scope}&dayElement=metal&imageSlot=required_alternative&eligible=false&limit=1`;
    const first = await app.inject({ method: "GET", url, headers: baseHeaders });
    expect(first.statusCode).toBe(200);
    expect(first.json()).toMatchObject({
      items: [{ assetId: "element-filter-052", reuseEligibility: { eligible: false } }],
    });
    const cursor = first.json<{ nextCursor: string }>().nextCursor;
    expect(cursor).toBeTruthy();
    const second = await app.inject({
      method: "GET",
      url: `${url}&cursor=${encodeURIComponent(cursor)}`,
      headers: baseHeaders,
    });
    expect(second.json()).toMatchObject({ items: [{ assetId: "element-filter-053" }] });
    const third = await app.inject({
      method: "GET",
      url: `${url}&cursor=${encodeURIComponent(second.json<{ nextCursor: string }>().nextCursor)}`,
      headers: baseHeaders,
    });
    expect(third.json()).toMatchObject({
      items: [{ assetId: "element-filter-054" }],
      nextCursor: null,
    });
    for (const changed of [
      url.replace("dayElement=metal", "dayElement=wood"),
      url.replace("imageSlot=required_alternative", "imageSlot=required_primary"),
    ])
      expect(
        (
          await app.inject({
            method: "GET",
            url: `${changed}&cursor=${encodeURIComponent(cursor)}`,
            headers: baseHeaders,
          })
        ).statusCode,
      ).toBe(400);
    const broad = await app.inject({
      method: "GET",
      url: `/admin/api/v1/outfit-images?scenario=${scope}&dayElement=metal&limit=1`,
      headers: baseHeaders,
    });
    expect(broad.json()).toMatchObject({ items: [{ assetId: "element-filter-000" }] });
    expect(
      (
        await app.inject({
          method: "GET",
          url: url.replace("dayElement=metal", "dayElement=wood"),
          headers: baseHeaders,
        })
      ).json(),
    ).toEqual({ items: [], nextCursor: null });
    expect(
      (
        await app.inject({
          method: "GET",
          url: url.replace("eligible=false", "eligible=true"),
          headers: baseHeaders,
        })
      ).json(),
    ).toEqual({ items: [], nextCursor: null });
  }, 15000);

  it("removes an invalidated future date from image reservations while keeping its visible use record", async () => {
    const use = (
      await pool.query<{ use_id: string; asset_id: string; fortune_date: string }>(
        "SELECT use_id,asset_id,fortune_date::text FROM daily_outfit_uses WHERE status='reserved' AND asset_id IS NOT NULL ORDER BY fortune_date DESC LIMIT 1",
      )
    ).rows[0];
    if (use === undefined) throw new Error("Expected a reserved image fixture");
    const imageUrl = `/admin/api/v1/outfit-images/${encodeURIComponent(use.asset_id)}`;
    const before = await app.inject({ method: "GET", url: imageUrl, headers: baseHeaders });
    expect(before.json().reservedDates).toContain(use.fortune_date);
    await pool.query(
      "UPDATE daily_outfit_uses SET status='replacement_required',revision=revision+1 WHERE asset_id=$1 AND fortune_date=$2 AND status='reserved'",
      [use.asset_id, use.fortune_date],
    );
    const after = await app.inject({ method: "GET", url: imageUrl, headers: baseHeaders });
    expect(after.json().reservedDates).not.toContain(use.fortune_date);
    const history = await app.inject({
      method: "GET",
      url: `/admin/api/v1/outfit-uses?assetId=${encodeURIComponent(use.asset_id)}&limit=50`,
      headers: baseHeaders,
    });
    expect(history.json().items).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ useId: use.use_id, status: "replacement_required" }),
      ]),
    );
  });
  it("carries appended inspection materials into a new published snapshot and invalidates only unsubmitted selections", async () => {
    const checks = new ImageInspectionService(new PostgresImageInspectionStore(pool));
    const context = (key: string, etag?: string, occurredAt = instant.toISOString()) => ({
      actorId: principal.accountId,
      requestId: key,
      idempotencyKey: key,
      occurredAt,
      ...(etag ? { ifMatch: etag } : {}),
    });
    const h = await generationHarness(150);
    const bytes = await sharp({
      create: { width: 80, height: 100, channels: 3, background: "#18293a" },
    })
      .png()
      .toBuffer();
    const imported = await new OutfitImageIntake(
      new PostgresOutfitImageIntakeStore(pool),
      h.binary,
    ).upload({
      bytes,
      declaredMediaType: "image/png",
      metadata: fixture("imageUploadMetadata"),
      context: context("inspection-pipeline-upload"),
    });
    if (imported.kind !== "ok") throw new Error("Standalone image upload failed");
    const sourceId = imported.value.asset.assetId;
    expect(imported.value.asset.fileUrl).toBeNull();
    const source = await library.getImage(image.assetId);
    const targetProfile = await library.getImage(sourceId);
    if (targetProfile.kind !== "ok") throw new Error("Missing intake profile");
    if (source.kind !== "ok" || source.value.profile === null)
      throw new Error("Missing original library image");
    const enabled = await library.saveImage(
      sourceId,
      {
        definition: source.value.profile.definition,
        confirmed: true,
        reuseEnabled: true,
        reason: "inspection workflow",
      },
      context("inspection-enable-original", targetProfile.etag!),
    );
    expect(enabled.kind).toBe("ok");
    const original = (
      await pool.query("SELECT asset_json FROM daily_image_assets WHERE asset_id=$1", [sourceId])
    ).rows[0].asset_json;
    const first = await checks.read(sourceId);
    if (first.kind !== "ok") throw new Error("Missing inspection read");
    const review: components["schemas"]["OutfitImageInspectionRequest"] = {
      checks: {
        colorAndCopyConsistency: "passed",
        garmentAndPersonIntegrity: "passed",
        rightsAndIdentityRisk: "passed",
        scenarioAndImitability: "passed",
        mobileAndWechatPreview: "passed",
        aiLabelCompliance: "passed",
      },
      rightsStatus: "cleared",
      aiLabelStatus: "not_applicable",
      rightsEvidence: [{ kind: "license", reference: "追加确认的授权材料-共享素材" }],
      notes: "补齐原素材检查",
    };
    const approved = await checks.append(
      sourceId,
      review,
      context("inspection-complete-original", first.etag!),
    );
    if (approved.kind !== "ok") throw new Error("Inspection failed");
    const occupied = new Set(
      (
        await pool.query<{ date: string }>(
          "SELECT fortune_date::text AS date FROM content_lifecycle_days",
        )
      ).rows.map((row) => row.date),
    );
    const dates = Array.from(
      { length: 31 },
      (_, i) => `2026-10-${String(i + 1).padStart(2, "0")}`,
    ).filter(
      (date) =>
        !occupied.has(date) &&
        planDateReasons(plan.definition, date, "required_alternative").length === 0,
    );
    if (dates.length < 2) throw new Error("Need two matching unused October fixtures");
    const target = await correctionFixture(dates[0]!, "inspected-source-publish");
    const future = await correctionFixture(dates[1]!, "inspected-source-open");
    for (const [index, t] of [target, future].entries()) {
      const read = await app.inject({ method: "GET", url: t.url, headers: baseHeaders });
      const selected = await app.inject({
        method: "PUT",
        url: t.url,
        headers: writeHeaders(`inspection-selected-target-${index}`, String(read.headers.etag)),
        payload: {
          planVersion: plan.planVersion,
          assetId: sourceId,
          allowRecentReuse: true,
          reason: "选用追加检查后的同一素材",
        },
      });
      expect(selected.statusCode, selected.body).toBe(200);
    }
    const store = new PostgresContentLifecycleStore(pool);
    const draft = await store.findDraft(target.draftId);
    const projected = draft!.modules.visual_and_rights!;
    expect(
      projected.assets.find((asset) => asset.assetId === sourceId)?.manualReview?.reviewId,
    ).toBe(approved.value.inspectionId);
    expect(projected.rightsRecords).toEqual(expect.arrayContaining(approved.value.rightsRecords));

    expect(
      await new DailyImageAssetService(store, h.binary, {
        now: () => instant,
      }).readPublicAssetBinary(sourceId),
    ).toBeNull();
    const frozen = await h.freeze(target.draftId, "inspection-freeze-published");
    expect(frozen.kind).toBe("submitted");
    if (frozen.kind !== "submitted") throw new Error("Freeze failed");
    const version = frozen.result.contentVersion;
    const release = new ContentReleaseService(new PostgresContentReleaseStore(pool), {
      now: () => new Date(`${dates[0]}T00:00:00Z`),
    });
    expect(
      (
        await release.publish({
          ...(await releaseInput(dates[0]!, "inspection-publish-source")),
          contentVersion: version,
        })
      ).kind,
    ).toBe("applied");
    const publicBinary = await new DailyImageAssetService(store, h.binary, {
      now: () => instant,
    }).readPublicAssetBinary(sourceId);
    expect(publicBinary?.bytes).toEqual(bytes);
    const snapshot = (
      await pool.query("SELECT snapshot FROM content_versions WHERE content_version=$1", [version])
    ).rows[0].snapshot;
    const imagesBefore = await store.readDailyImageSet(version);
    const incomplete = {
      ...review,
      checks: { ...review.checks, colorAndCopyConsistency: "failed" as const },
      notes: "检查发现该素材颜色不一致，需要替换",
    };
    const pending = await checks.append(
      sourceId,
      incomplete,
      context("inspection-recheck-source", approved.etag!, `${dates[0]}T01:00:00Z`),
    );
    expect(pending.kind).toBe("ok");
    const selectedAfter = await app.inject({
      method: "GET",
      url: future.url,
      headers: baseHeaders,
    });
    expect(selectedAfter.json().currentUse.status).toBe("replacement_required");
    expect(await h.freeze(future.draftId, "inspection-block-unready")).toEqual({
      kind: "invalid_state",
    });
    expect(
      (
        await pool.query("SELECT snapshot FROM content_versions WHERE content_version=$1", [
          version,
        ])
      ).rows[0].snapshot,
    ).toEqual(snapshot);
    expect(await store.readDailyImageSet(version)).toEqual(imagesBefore);
    expect(
      (await pool.query("SELECT asset_json FROM daily_image_assets WHERE asset_id=$1", [sourceId]))
        .rows[0].asset_json,
    ).toEqual(original);
    const published = await store.readVersionView(version);
    expect(
      projectPublishedDailyContent(published!.version, published!.imageSet!)?.looks.some(
        (look) => look.coverImage.assetId === sourceId,
      ),
    ).toBe(true);
  });
});
