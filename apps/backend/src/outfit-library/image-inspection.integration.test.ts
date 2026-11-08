import { ImageInspectionService } from "./image-inspection.service";
import { PostgresImageInspectionStore } from "./postgres-image-inspection.store";
import { AdminImageInspectionController } from "../admin-http/admin-image-inspection.controller";
import "reflect-metadata";
import { readFileSync } from "node:fs";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { resolve } from "node:path";
import { createHash } from "node:crypto";
import { Module } from "@nestjs/common";
import { APP_FILTER, NestFactory } from "@nestjs/core";
import { FastifyAdapter, type NestFastifyApplication } from "@nestjs/platform-fastify";
import { Pool } from "pg";
import sharp from "sharp";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import type { components } from "@five/api-contract";
import { AdminHttpExceptionFilter } from "../admin-http/admin-http-exception.filter";
import { AdminOutfitImageUploadController } from "../admin-http/admin-outfit-image-upload.controller";
import { AdminOutfitLibraryController } from "../admin-http/admin-outfit-library.controller";
import { AdminImageController } from "../admin-http/admin-image.controller";
import { PublicImageController } from "../admin-http/public-image.controller";
import { installAdminImageMultipart } from "../admin-http/admin-image-multipart";
import {
  DAILY_IMAGE_ASSET_SERVICE,
  OUTFIT_LIBRARY_SERVICE,
} from "../admin-http/admin-http.providers";
import { installAdminRequestProtection } from "../admin-http/admin-request-protection";
import type { AdminAuthService, SessionPrincipal } from "../admin-auth/admin-auth.service";
import { RequestContextResolver } from "../request-context/request-context-resolver";
import { AdminOperationsDateResolver } from "../admin-operations/admin-operations-date.resolver";
import { PostgresAdminOperationsStore } from "../admin-operations/postgres-admin-operations.store";
import { AdminOperationsService } from "../admin-operations/admin-operations.service";
import { CalendarRuleEngine } from "../calendar/calendar-rule-engine";
import { PostgresContentLifecycleStore } from "../content-lifecycle/postgres-content-lifecycle.store";
import { ContentLifecycleService } from "../content-lifecycle/content-lifecycle.service";
import { DailyImageAssetService } from "../daily-images/daily-image-asset.service";
import { LocalBinaryImageAssetStore } from "../daily-images/local-binary-image-asset.store";
import { OutfitImageIntake, type OutfitImageUploadResult } from "./outfit-image-intake";
import { PostgresOutfitImageIntakeStore } from "./postgres-outfit-image-intake.store";
import { OutfitLibraryService } from "./outfit-library.service";
import { PostgresOutfitLibraryStore } from "./postgres-outfit-library.store";
import { OutfitLibraryCursor } from "./outfit-library.tokens";
import { isOutfitSchema } from "./outfit-library.validation";
import { StructuredDailyContentGenerator } from "../content-production/structured-daily-content.generator";
import { prepareImmediatePublicationModules } from "../content-lifecycle/immediate-publication-modules";

const databaseUrl = process.env.FIVE_IMAGE_INSPECTION_TEST_DATABASE_URL;
const describeDatabase = databaseUrl === undefined ? describe.skip : describe;
const fixtures = JSON.parse(
  readFileSync(resolve(process.cwd(), "../../docs/api/examples/outfit-library.json"), "utf8"),
) as Record<string, { example: { value: unknown } }>;
const metadata = fixtures.imageUploadMetadata!.example
  .value as components["schemas"]["ImageAssetUploadMetadata"];
const instant = new Date("2026-09-11T08:00:00Z");
const principal: SessionPrincipal = {
  accountId: "intake-operator",
  username: "operator",
  credentialRevision: 1,
  csrfToken: "c".repeat(43),
  sessionTokenDigest: Buffer.alloc(32, 1),
  issuedAt: instant,
  absoluteExpiresAt: new Date("2026-09-12T08:00:00Z"),
  idleExpiresAt: new Date("2026-09-11T08:30:00Z"),
};
const authenticate = vi.fn(
  async (
    input: Parameters<AdminAuthService["authenticateSession"]>[0],
  ): Promise<SessionPrincipal | null> =>
    input.requireCsrf && input.csrfToken !== principal.csrfToken ? null : principal,
);
let intake: OutfitImageIntake;
let inspections: ImageInspectionService;
let images: DailyImageAssetService;
let library: OutfitLibraryService;
@Module({
  controllers: [
    AdminOutfitImageUploadController,
    AdminImageInspectionController,
    AdminOutfitLibraryController,
    AdminImageController,
    PublicImageController,
  ],
  providers: [
    { provide: ImageInspectionService, useFactory: () => inspections },
    { provide: OutfitImageIntake, useFactory: () => intake },
    { provide: DAILY_IMAGE_ASSET_SERVICE, useFactory: () => images },
    { provide: OUTFIT_LIBRARY_SERVICE, useFactory: () => library },
    {
      provide: RequestContextResolver,
      useValue: new RequestContextResolver({ now: () => instant }),
    },
    { provide: APP_FILTER, useClass: AdminHttpExceptionFilter },
  ],
})
class InspectionTestModule {}

describeDatabase("append-only image inspection HTTP and PostgreSQL", () => {
  let pool: Pool;
  let app: NestFastifyApplication;
  let directory: string;
  let bytes: Buffer;
  let uploaded: OutfitImageUploadResult;
  const headers = {
    cookie: `five_admin_session=${"s".repeat(43)}`,
    origin: "http://127.0.0.1:3000",
    "x-csrf-token": principal.csrfToken,
  };
  const migrationOptions = {
    databaseUrl: databaseUrl!,
    dir: resolve(process.cwd(), "migrations"),
    migrationsTable: "pgmigrations",
    ignorePattern: "(?!0000(?:0[1-9]|1[0-9]|2[0-8])_).*",
    log: () => undefined,
  };
  beforeAll(async () => {
    if (!new URL(databaseUrl!).pathname.startsWith("/five_image_inspection_test_"))
      throw new Error("Image intake requires an isolated disposable database");
    const { runner } = await import("node-pg-migrate");
    await runner({ ...migrationOptions, direction: "up" });
    pool = new Pool({ connectionString: databaseUrl, max: 8 });
    directory = await mkdtemp(resolve(tmpdir(), "five-image-intake-"));
    const binaries = new LocalBinaryImageAssetStore(directory);
    inspections = new ImageInspectionService(new PostgresImageInspectionStore(pool));
    intake = new OutfitImageIntake(new PostgresOutfitImageIntakeStore(pool), binaries);
    images = new DailyImageAssetService(new PostgresContentLifecycleStore(pool), binaries, {
      now: () => instant,
    });
    const lifecycle = new ContentLifecycleService(new PostgresContentLifecycleStore(pool), {
      now: () => instant,
    });
    const draft = await lifecycle.createDraft({
      actorId: principal.accountId,
      copyFromContentVersion: null,
      fortuneDate: "2026-09-11",
      requestId: "intake-existing-date-draft",
    });
    expect(draft.kind).toBe("created");
    library = new OutfitLibraryService(
      new PostgresOutfitLibraryStore(
        pool,
        new OutfitLibraryCursor((value) => createHash("sha256").update(value).digest()),
      ),
    );
    bytes = await sharp({ create: { width: 8, height: 8, channels: 3, background: "#112233" } })
      .png()
      .toBuffer();
    app = await NestFactory.create<NestFastifyApplication>(
      InspectionTestModule,
      new FastifyAdapter({ logger: false }),
      { logger: false },
    );
    installAdminRequestProtection(
      app.getHttpAdapter().getInstance(),
      {
        authenticateSession: authenticate,
        preflight: vi.fn(),
        recordCsrfRejected: vi.fn(async () => undefined),
      },
      new Set([headers.origin]),
    );
    await installAdminImageMultipart(app.getHttpAdapter().getInstance());
    await app.init();
  });
  afterAll(async () => {
    await app?.close();
    await pool?.end();
    if (directory) await rm(directory, { recursive: true, force: true });
  });

  function upload(key: string, file = bytes, meta: unknown = metadata, extra = "") {
    const boundary = "five-intake-boundary";
    const payload = Buffer.concat([
      Buffer.from(
        `--${boundary}\r\nContent-Disposition: form-data; name="metadata"\r\n\r\n${JSON.stringify(meta)}\r\n--${boundary}\r\nContent-Disposition: form-data; name="file"; filename="outfit.png"\r\nContent-Type: image/png\r\n\r\n`,
      ),
      file,
      Buffer.from(`\r\n${extra}--${boundary}--\r\n`),
    ]);
    return app.inject({
      method: "POST",
      url: "/admin/api/v1/outfit-images",
      headers: {
        ...headers,
        "content-type": `multipart/form-data; boundary=${boundary}`,
        "idempotency-key": key,
      },
      payload,
    });
  }
  let initialEtag: string;
  let currentEtag: string;
  let profileEtag: string;
  const partial = fixtures.inspectionPartial!.example
    .value as components["schemas"]["OutfitImageInspectionRequest"];
  const complete: typeof partial = {
    ...structuredClone(partial),
    checks: {
      colorAndCopyConsistency: "passed",
      garmentAndPersonIntegrity: "passed",
      rightsAndIdentityRisk: "passed",
      scenarioAndImitability: "passed",
      mobileAndWechatPreview: "passed",
      aiLabelCompliance: "passed",
    },
    rightsStatus: "cleared",
    rightsEvidence: [{ kind: "license", reference: "人工核对的授权材料A" }],
    notes: "检查已完成",
  };
  const context = (key: string, etag?: string) => ({
    actorId: principal.accountId,
    requestId: key,
    idempotencyKey: key,
    occurredAt: instant.toISOString(),
    ...(etag ? { ifMatch: etag } : {}),
  });
  function url(id = uploaded.asset.assetId) {
    return `/admin/api/v1/outfit-images/${id}/inspections`;
  }
  function append(key: string, body = partial, etag = currentEtag) {
    return app.inject({
      method: "POST",
      url: url(),
      headers: { ...headers, "if-match": etag, "idempotency-key": key },
      payload: body,
    });
  }
  async function read() {
    return app.inject({ method: "GET", url: url(), headers });
  }

  it("migrates through an empty rollback without changing prior data", async () => {
    const { runner } = await import("node-pg-migrate");
    await runner({ ...migrationOptions, direction: "down", count: 1 });
    expect(
      (await pool.query("SELECT to_regclass('image_asset_inspections') AS table_name")).rows[0]
        .table_name,
    ).toBeNull();
    await runner({ ...migrationOptions, direction: "up" });
    const response = await upload("inspection-upload-source-001");
    expect(response.statusCode).toBe(201);
    uploaded = response.json<OutfitImageUploadResult>();
    const t = await library.createTemplate(
      fixtures.templateCreate!.example.value,
      context("inspection-create-template-001"),
    );
    if (t.kind !== "ok") throw new Error("missing template");
    const frozen = await library.freezeTemplate(
      t.value.templateId,
      fixtures.templateFreeze!.example.value,
      context("inspection-freeze-template-001", t.etag!),
    );
    if (frozen.kind !== "ok" || !frozen.value.selectedVersion)
      throw new Error("missing frozen template");
    const planInput = structuredClone(fixtures.planCreate!.example.value);
    if (!isOutfitSchema("CreateOutfitPlanRequest", planInput)) throw new Error("bad fixture");
    planInput.templateVersion = frozen.value.selectedVersion.templateVersion;
    const plan = await library.createPlan(planInput, context("inspection-create-plan-001"));
    if (plan.kind !== "ok") throw new Error("missing plan");
    const profile = await library.getImage(uploaded.asset.assetId);
    if (profile.kind !== "ok") throw new Error("missing profile");
    const definition = structuredClone(fixtures.profileSave!.example.value);
    if (!isOutfitSchema("SaveOutfitImageProfileRequest", definition))
      throw new Error("bad profile fixture");
    definition.definition.planVersions = [plan.value.planVersion];
    definition.confirmed = true;
    definition.reuseEnabled = true;
    const saved = await library.saveImage(
      uploaded.asset.assetId,
      definition,
      context("inspection-save-profile-001", profile.etag!),
    );
    if (saved.kind !== "ok") throw new Error("profile save failed");
    profileEtag = saved.etag!;
    const responseRead = await read();
    expect(responseRead.statusCode).toBe(200);
    expect(responseRead.json()).toMatchObject({
      revision: 0,
      latest: null,
      items: [],
      source: uploaded.asset,
    });
    initialEtag = currentEtag = String(responseRead.headers.etag);
  });
  it("saves partial checks without inventing approval or modifying source bytes and metadata", async () => {
    const before = (
      await pool.query("SELECT * FROM daily_image_assets WHERE asset_id=$1", [
        uploaded.asset.assetId,
      ])
    ).rows[0];
    const saved = await append("inspection-partial-001");
    expect(saved.statusCode, saved.body).toBe(200);
    expect(saved.json()).toMatchObject({ revision: 1, reviewStatus: "pending", review: partial });
    currentEtag = String(saved.headers.etag);
    const after = (
      await pool.query("SELECT * FROM daily_image_assets WHERE asset_id=$1", [
        uploaded.asset.assetId,
      ])
    ).rows[0];
    expect(after).toEqual(before);
    const image = await library.getImage(uploaded.asset.assetId);
    expect(image.kind === "ok" && image.value.reuseEligibility.eligible).toBe(true);
  });
  it("uses a classified pending image, preserves facts, retries safely and freezes without a separate review gate", async () => {
    const modules = prepareImmediatePublicationModules(
      new StructuredDailyContentGenerator().generate("2026-09-08"),
      (["required_primary", "required_alternative"] as const).map((imageSlot, index) => ({
        asset: {
          ...uploaded.asset,
          assetId: `pending-fixture-${index}`,
          sha256: String(index + 1).repeat(64),
          rightsRecordIds: [`pending-fixture-rights-${index}`],
        },
        draftId: "pending-outfit-draft",
        fortuneDate: "2026-09-08",
        imageSlot,
        reviewLocked: false,
        selectedForSlot: true,
        selectionSource: "outfit_generation" as const,
        storageKey: "test-only-existing-cover",
        uploadedAt: instant.toISOString(),
      })),
    );
    if (modules === null) throw Error("Missing pending fixture modules");
    for (const id of ["pending-outfit-source", "pending-outfit-draft"])
      await pool.query(
        `INSERT INTO content_drafts(draft_id,fortune_date,draft_revision,modules,created_at,updated_at)
         VALUES($1,'2026-09-08',1,$2::jsonb,$3,$3)`,
        [id, JSON.stringify(modules), instant],
      );
    // The previous test stopped at the inspection gate. Saving now reaches
    // reference validation, so both pre-existing covers must be real stored candidates.
    for (const asset of modules.visual_and_rights!.assets) {
      const slot = modules.visual_and_rights!.looks.find(
        (look) => look.coverAssetId === asset.assetId,
      )!.imageSlot;
      await pool.query(
        "INSERT INTO daily_image_assets(asset_id,storage_key,sha256,asset_json,uploaded_at) VALUES($1,$2,$3,$4,$5)",
        [
          asset.assetId,
          `${asset.sha256.slice(0, 2)}/${asset.sha256}.png`,
          asset.sha256,
          JSON.stringify(asset),
          instant,
        ],
      );
      await pool.query(
        "INSERT INTO draft_image_candidates(draft_id,asset_id,fortune_date,image_slot,review_locked,uploaded_at) VALUES('pending-outfit-draft',$1,'2026-09-08',$2,true,$3)",
        [asset.assetId, slot, instant],
      );
    }
    await pool.query(
      `INSERT INTO day_corrections(correction_id,fortune_date,draft_id,source_draft_id,
       baseline_lifecycle_revision,correction_revision,status,created_at,updated_at)
       VALUES('pending-outfit-correction','2026-09-08','pending-outfit-draft','pending-outfit-source',0,1,'open',$1,$1)`,
      [instant],
    );
    const path =
      "/admin/api/v1/day-corrections/pending-outfit-correction/outfits/required_alternative";
    const before = await app.inject({ method: "GET", url: path, headers });
    expect(before.statusCode).toBe(200);
    const candidate = before
      .json<components["schemas"]["DayOutfitSelection"]>()
      .candidates.find((item) => item.assetId === uploaded.asset.assetId)!;
    expect(candidate).toMatchObject({ hardEligible: true, canSavePendingInspection: false });
    const payload = {
      planVersion: candidate.plan.planVersion,
      assetId: uploaded.asset.assetId,
      allowRecentReuse: false,
      reason: "先排入草稿，完成检查后重新确认",
    };
    const submit = (key: string, pending: boolean) =>
      app.inject({
        method: "PUT",
        url: path,
        headers: { ...headers, "if-match": String(before.headers.etag), "idempotency-key": key },
        payload: { ...payload, savePendingInspection: pending },
      });
    const invalidGeneration = await app.inject({
      method: "PUT",
      url: path,
      headers: {
        ...headers,
        "if-match": String(before.headers.etag),
        "idempotency-key": "pending-no-generation",
      },
      payload: { ...payload, assetId: null, savePendingInspection: true },
    });
    expect(invalidGeneration.statusCode).toBe(400);
    const first = await submit("pending-draft-bind", false);
    expect(first.statusCode, first.body).toBe(200);
    expect(first.json().use).toMatchObject({
      assetId: uploaded.asset.assetId,
      status: "reserved",
      origin: "library",
    });
    expect((await submit("pending-draft-bind", false)).json()).toEqual(first.json());
    const refreshed = await app.inject({ method: "GET", url: path, headers });
    const savedUse = first.json<components["schemas"]["DayOutfitSelectionResult"]>().use;
    const currentUse = refreshed.json<components["schemas"]["DayOutfitSelection"]>().currentUse!;
    expect(currentUse).toEqual({
      ...savedUse,
      createdAt: currentUse.createdAt,
      updatedAt: currentUse.updatedAt,
    });
    expect(Date.parse(currentUse.createdAt)).toBe(Date.parse(savedUse.createdAt));
    expect(Date.parse(currentUse.updatedAt)).toBe(Date.parse(savedUse.updatedAt));
    const source = (await read()).json<components["schemas"]["OutfitImageInspectionHistory"]>();
    expect(source.latest?.reviewStatus).toBe("pending");
    expect(source.source).toEqual(uploaded.asset);
    const dates = new AdminOperationsDateResolver(
      new RequestContextResolver({ now: () => instant }),
    );
    const operations = new AdminOperationsService(
      new PostgresAdminOperationsStore(pool, dates),
      dates,
      new CalendarRuleEngine(),
    );
    const calendarDay = (await operations.calendar("2026-09")).items.find(
      (day) => day.fortuneDate === "2026-09-08",
    )!;
    expect(calendarDay.outfitProgress).toEqual({
      source: "editing",
      targetCount: 3,
      selectedCount: 1,
      pendingReviewCount: 1,
      missingSlots: ["required_primary", "optional"],
    });
    expect(calendarDay.pendingCorrection).not.toHaveProperty("imageCandidates");
    const savedDraft = await new ContentLifecycleService(new PostgresContentLifecycleStore(pool), {
      now: () => instant,
    }).getDraft("pending-outfit-draft");
    expect(
      savedDraft?.modules.visual_and_rights?.looks.find(
        (look) => look.imageSlot === "required_alternative",
      )?.coverAssetId,
    ).toBe(uploaded.asset.assetId);
    expect(
      savedDraft?.modules.visual_and_rights?.rightsRecords.some((record) =>
        record.reference.includes("待补权利材料"),
      ),
    ).toBe(true);
    const lifecycle = new ContentLifecycleService(new PostgresContentLifecycleStore(pool), {
      now: () => instant,
    });
    expect(
      await lifecycle.submitCorrectionDraft({
        actorId: principal.accountId,
        draftId: "pending-outfit-draft",
        expectedDraftRevision: first.json().draftRevision,
        idempotencyKey: "pending-save-freeze",
        requestId: "pending-save-freeze",
      }),
    ).toMatchObject({ kind: "submitted", result: { state: "approved" } });
  });

  it("completes checks once under concurrent retries and exposes current eligibility with real material records", async () => {
    const etag = currentEtag;
    const responses = await Promise.all([
      append("inspection-approved-001", complete, etag),
      append("inspection-approved-001", complete, etag),
    ]);
    expect(responses.map((r) => r.statusCode)).toEqual([200, 200]);
    expect(responses[0]!.json()).toEqual(responses[1]!.json());
    const saved = responses[0]!.json<components["schemas"]["OutfitImageInspection"]>();
    expect(saved.reviewStatus).toBe("approved");
    expect(saved.rightsRecords[0]?.reference).toBe("人工核对的授权材料A");
    currentEtag = String(responses[0]!.headers.etag);
    const image = await library.getImage(uploaded.asset.assetId);
    expect(image.kind === "ok" && image.value.reuseEligibility.eligible).toBe(true);
    expect(image.kind === "ok" && image.etag).toBe(profileEtag);
    const conflict = await append(
      "inspection-approved-001",
      { ...complete, notes: "different intent" },
      etag,
    );
    expect(conflict.statusCode).toBe(409);
    expect((await append("inspection-stale-001", partial, initialEtag)).statusCode).toBe(412);
    const path =
      "/admin/api/v1/day-corrections/pending-outfit-correction/outfits/required_alternative";
    const before = await app.inject({ method: "GET", url: path, headers });
    expect(before.json().currentUse.status).toBe("reserved");
    expect(before.json().candidates).toEqual([]); // The edited date is already an immutable snapshot.
    const frozen = await pool.query(
      `SELECT asset->>'reviewStatus' AS status FROM content_versions version
      CROSS JOIN LATERAL jsonb_array_elements(version.snapshot #> '{visual_and_rights,assets}') asset
      WHERE version.draft_id='pending-outfit-draft' AND asset->>'assetId'=$1`,
      [uploaded.asset.assetId],
    );
    expect(frozen.rows).toEqual([{ status: "pending" }]);
  });
  it("keeps pause independent from a complete inspection and paginates immutable history", async () => {
    const image = await library.getImage(uploaded.asset.assetId);
    if (image.kind !== "ok" || !image.value.profile) throw new Error("missing classified image");
    const paused = await library.saveImage(
      uploaded.asset.assetId,
      {
        definition: image.value.profile.definition,
        confirmed: true,
        reuseEnabled: false,
        reason: "pause",
      },
      context("inspection-pause-profile-001", image.etag!),
    );
    expect(paused.kind).toBe("ok");
    const saved = await append("inspection-recheck-001", complete);
    expect(saved.statusCode).toBe(200);
    currentEtag = String(saved.headers.etag);
    const now = await library.getImage(uploaded.asset.assetId);
    expect(now.kind === "ok" && now.value.reuseEligibility.reasons).toContain("reuse_disabled");
    const first = await app.inject({ method: "GET", url: url() + "?limit=1", headers });
    expect(first.json().items.map((x: { revision: number }) => x.revision)).toEqual([3]);
    expect(first.json().latest.revision).toBe(3);
    const next = await app.inject({
      method: "GET",
      url: url() + `?limit=1&cursor=${first.json().nextCursor}`,
      headers,
    });
    expect(next.json().items.map((x: { revision: number }) => x.revision)).toEqual([2]);
    expect(next.json().latest.revision).toBe(3);
  });
  it("retains a failed check and can reject invalid source or missing clearance evidence without appending", async () => {
    const bad = {
      ...partial,
      checks: { ...partial.checks, garmentAndPersonIntegrity: "failed" as const },
    };
    const saved = await append("inspection-failed-001", bad);
    expect(saved.statusCode).toBe(200);
    expect(saved.json().reviewStatus).toBe("rejected");
    currentEtag = String(saved.headers.etag);
    expect(
      (await append("inspection-invalid-label-001", { ...complete, aiLabelStatus: "complete" }))
        .statusCode,
    ).toBe(400);
    expect(
      (await append("inspection-missing-proof-001", { ...complete, rightsEvidence: [] }))
        .statusCode,
    ).toBe(400);
    expect((await read()).json().revision).toBe(4);
  });
  it("rolls back the inspection if its idempotency receipt fails and retries the original request", async () => {
    await pool.query(`CREATE FUNCTION fail_inspection_receipt() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'test failure'; END $$;
      CREATE TRIGGER fail_inspection_receipt BEFORE INSERT ON image_asset_inspection_requests FOR EACH ROW EXECUTE FUNCTION fail_inspection_receipt()`);
    try {
      expect((await append("inspection-retry-receipt-001", complete)).statusCode).toBe(503);
      expect((await read()).json().revision).toBe(4);
    } finally {
      await pool.query(
        "DROP TRIGGER fail_inspection_receipt ON image_asset_inspection_requests; DROP FUNCTION fail_inspection_receipt()",
      );
    }
    const saved = await append("inspection-retry-receipt-001", complete);
    expect(saved.statusCode).toBe(200);
    currentEtag = String(saved.headers.etag);
    expect((await pool.query("SELECT count(*) FROM image_asset_inspections")).rows[0].count).toBe(
      "5",
    );
  });
  it("protects history and rejects unauthorized writes and missing preconditions", async () => {
    await expect(
      pool.query("UPDATE image_asset_inspections SET actor_id='other'"),
    ).rejects.toThrow();
    await expect(pool.query("TRUNCATE image_asset_inspection_requests")).rejects.toThrow(
      /immutable/,
    );
    const { runner } = await import("node-pg-migrate");
    await expect(runner({ ...migrationOptions, direction: "down", count: 1 })).rejects.toThrow(
      /cannot discard/,
    );
    expect(
      (await app.inject({ method: "POST", url: url(), headers, payload: partial })).statusCode,
    ).toBe(428);
    expect((await app.inject({ method: "GET", url: url() })).statusCode).toBe(401);
    expect(
      (
        await app.inject({
          method: "POST",
          url: url(),
          headers: {
            ...headers,
            "x-csrf-token": "wrong",
            "if-match": currentEtag,
            "idempotency-key": "inspection-csrf-test",
          },
          payload: partial,
        })
      ).statusCode,
    ).toBe(403);
    expect(
      (await app.inject({ method: "GET", url: url() + "?limit=100", headers })).statusCode,
    ).toBe(400);
  });
});
