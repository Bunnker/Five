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

const databaseUrl = process.env.FIVE_IMAGE_INTAKE_TEST_DATABASE_URL;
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
let images: DailyImageAssetService;
let library: OutfitLibraryService;
@Module({
  controllers: [
    AdminOutfitImageUploadController,
    AdminOutfitLibraryController,
    AdminImageController,
    PublicImageController,
  ],
  providers: [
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
class IntakeTestModule {}

describeDatabase("library image intake HTTP and PostgreSQL", () => {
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
    ignorePattern: "(?!0000(?:0[1-9]|1[0-9]|2[0-7])_).*",
    log: () => undefined,
  };
  beforeAll(async () => {
    if (!new URL(databaseUrl!).pathname.startsWith("/five_image_intake_test_"))
      throw new Error("Image intake requires an isolated disposable database");
    const { runner } = await import("node-pg-migrate");
    await runner({ ...migrationOptions, direction: "up" });
    pool = new Pool({ connectionString: databaseUrl, max: 8 });
    directory = await mkdtemp(resolve(tmpdir(), "five-image-intake-"));
    const binaries = new LocalBinaryImageAssetStore(directory);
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
      IntakeTestModule,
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
  async function contentFacts() {
    return (
      await pool.query(`SELECT
      (SELECT jsonb_agg(to_jsonb(draft) ORDER BY draft.draft_id) FROM content_drafts draft) AS drafts,
      (SELECT count(*) FROM content_versions) AS versions,
      (SELECT count(*) FROM daily_outfit_uses) AS uses,
      (SELECT count(*) FROM draft_image_candidates) AS candidates,
      (SELECT count(*) FROM daily_content_image_jobs) AS jobs`)
    ).rows[0];
  }

  it("can roll back an empty intake migration and reapply it", async () => {
    const latest = (
      await pool.query<{ name: string }>("SELECT name FROM pgmigrations ORDER BY id DESC LIMIT 1")
    ).rows[0]!.name;
    expect(latest).toBe("000027_create_library_image_intakes");
    const { runner } = await import("node-pg-migrate");
    await runner({ ...migrationOptions, direction: "down", count: 1 });
    expect(
      (await pool.query("SELECT to_regclass('library_image_intakes') AS table_name")).rows[0]
        .table_name,
    ).toBeNull();
    await runner({ ...migrationOptions, direction: "up" });
  });
  it("uploads, lists, previews privately, and replays without touching date content", async () => {
    const before = await contentFacts();
    const [response, concurrentReplay] = await Promise.all([
      upload("intake-first-request-001"),
      upload("intake-first-request-001"),
    ]);
    expect(concurrentReplay.statusCode).toBe(201);
    expect(concurrentReplay.json()).toEqual(response.json());
    expect(response.statusCode).toBe(201);
    uploaded = response.json<OutfitImageUploadResult>();
    expect(isOutfitSchema("OutfitImageUploadResult", uploaded)).toBe(true);
    expect(uploaded.asset.reviewStatus).toBe("pending");
    expect(uploaded.reused).toBe(false);
    const replay = await upload("intake-first-request-001");
    expect(replay.statusCode).toBe(201);
    expect(replay.json()).toEqual(uploaded);
    const profile = await app.inject({
      method: "GET",
      url: `/admin/api/v1/outfit-images/${uploaded.asset.assetId}`,
      headers,
    });
    expect(profile.json()).toMatchObject({
      assetId: uploaded.asset.assetId,
      revision: 0,
      profile: null,
      reuseEligibility: { eligible: false },
    });
    const preview = await app.inject({ method: "GET", url: uploaded.previewUrl, headers });
    expect(preview.statusCode).toBe(200);
    expect(preview.rawPayload).toEqual(bytes);
    expect(
      (await app.inject({ method: "GET", url: `/api/v1/image-assets/${uploaded.asset.assetId}` }))
        .statusCode,
    ).toBe(404);
    expect(await contentFacts()).toEqual(before);
    expect((await pool.query("SELECT count(*) FROM library_image_intakes")).rows[0].count).toBe(
      "1",
    );
  });
  it("preserves original provenance for duplicate bytes and rejects a changed request under one key", async () => {
    const changed = { ...metadata, altText: "不能覆盖原始素材说明" };
    const duplicate = await upload("intake-duplicate-request-001", bytes, changed);
    expect(duplicate.statusCode).toBe(200);
    expect(duplicate.json()).toMatchObject({ asset: uploaded.asset, reused: true });
    expect((await upload("intake-first-request-001", bytes, changed)).statusCode).toBe(409);
    expect((await pool.query("SELECT count(*) FROM daily_image_assets")).rows[0].count).toBe("1");
    expect(
      (await pool.query("SELECT count(*) FROM outfit_image_profile_currents")).rows[0].count,
    ).toBe("0");
  });
  it("deduplicates concurrent files while retaining one receipt per logical request", async () => {
    const file = await sharp({
      create: { width: 9, height: 8, channels: 3, background: "#445566" },
    })
      .png()
      .toBuffer();
    const replies = await Promise.all(
      Array.from({ length: 5 }, (_, i) => upload(`intake-concurrent-request-${i}`, file)),
    );
    expect(replies.filter((r) => r.statusCode === 201)).toHaveLength(1);
    expect(new Set(replies.map((r) => r.json<OutfitImageUploadResult>().asset.assetId)).size).toBe(
      1,
    );
    expect((await pool.query("SELECT count(*) FROM daily_image_assets")).rows[0].count).toBe("2");
  });
  it("rolls back a new asset when its receipt fails and safely retries the same bytes", async () => {
    const before = (await pool.query("SELECT count(*) FROM daily_image_assets")).rows[0].count;
    const file = await sharp({
      create: { width: 10, height: 8, channels: 3, background: "#667788" },
    })
      .png()
      .toBuffer();
    await pool.query(`CREATE FUNCTION reject_test_intake() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'test receipt failure'; END $$;
      CREATE TRIGGER reject_test_intake BEFORE INSERT ON library_image_intakes FOR EACH ROW EXECUTE FUNCTION reject_test_intake()`);
    try {
      expect((await upload("intake-retry-receipt-001", file)).statusCode).toBe(503);
      expect((await pool.query("SELECT count(*) FROM daily_image_assets")).rows[0].count).toBe(
        before,
      );
    } finally {
      await pool.query(
        "DROP TRIGGER reject_test_intake ON library_image_intakes; DROP FUNCTION reject_test_intake()",
      );
    }
    expect((await upload("intake-retry-receipt-001", file)).statusCode).toBe(201);
  });
  it("keeps manually saved classification and a paused reuse setting when the file is uploaded again", async () => {
    const context = (key: string, etag?: string) => ({
      actorId: principal.accountId,
      requestId: key,
      idempotencyKey: key,
      occurredAt: instant.toISOString(),
      ...(etag ? { ifMatch: etag } : {}),
    });
    const template = await library.createTemplate(
      fixtures.templateCreate!.example.value,
      context("intake-create-template-001"),
    );
    if (template.kind !== "ok") throw new Error("Template creation failed");
    const frozen = await library.freezeTemplate(
      template.value.templateId,
      fixtures.templateFreeze!.example.value,
      context("intake-freeze-template-001", template.etag!),
    );
    if (frozen.kind !== "ok" || !frozen.value.selectedVersion)
      throw new Error("Template freeze failed");
    const planInput = structuredClone(fixtures.planCreate!.example.value);
    if (!isOutfitSchema("CreateOutfitPlanRequest", planInput))
      throw new Error("Invalid plan fixture");
    planInput.templateVersion = frozen.value.selectedVersion.templateVersion;
    const plan = await library.createPlan(planInput, context("intake-create-plan-001"));
    if (plan.kind !== "ok") throw new Error("Plan creation failed");
    const before = await library.getImage(uploaded.asset.assetId);
    if (before.kind !== "ok") throw new Error("Missing uploaded profile");
    const classification = structuredClone(fixtures.profileSave!.example.value);
    if (!isOutfitSchema("SaveOutfitImageProfileRequest", classification))
      throw new Error("Invalid profile fixture");
    classification.definition.planVersions = [plan.value.planVersion];
    classification.reuseEnabled = false;
    const saved = await library.saveImage(
      uploaded.asset.assetId,
      classification,
      context("intake-classify-image-001", before.etag!),
    );
    if (saved.kind !== "ok") throw new Error("Classification save failed");
    const repeated = await upload("intake-repeat-classified-001", bytes, {
      ...metadata,
      altText: "重传不覆盖分类",
    });
    expect(repeated.statusCode).toBe(200);
    expect(repeated.json()).toMatchObject({ asset: uploaded.asset, reused: true });
    const after = await library.getImage(uploaded.asset.assetId);
    if (after.kind !== "ok") throw new Error("Missing saved profile");
    expect(after.value).toEqual(saved.value);
    expect(after.etag).toBe(saved.etag);
  });
  it("protects existing intake receipts against mutation and destructive rollback", async () => {
    await expect(
      pool.query("UPDATE library_image_intakes SET request_id='overwritten-request'"),
    ).rejects.toThrow(/immutable/);
    await expect(pool.query("TRUNCATE library_image_intakes")).rejects.toThrow(/immutable/);
    const { runner } = await import("node-pg-migrate");
    await expect(runner({ ...migrationOptions, direction: "down", count: 1 })).rejects.toThrow(
      /cannot discard/,
    );
    expect((await pool.query("SELECT count(*) FROM library_image_intakes")).rows[0].count).toBe(
      "9",
    );
  });
  it("rejects unauthorized writes before parsing and disallows date-binding fields", async () => {
    authenticate.mockResolvedValueOnce(null);
    expect(
      (
        await app.inject({
          method: "POST",
          url: "/admin/api/v1/outfit-images",
          headers: { ...headers, "content-type": "multipart/form-data; boundary=bad" },
          payload: "not multipart",
        })
      ).statusCode,
    ).toBe(401);
    expect(
      (
        await app.inject({
          method: "POST",
          url: "/admin/api/v1/outfit-images",
          headers: { ...headers, "x-csrf-token": "wrong" },
          payload: {},
        })
      ).statusCode,
    ).toBe(403);
    expect(
      (
        await upload(
          "intake-unexpected-field-001",
          bytes,
          metadata,
          `--five-intake-boundary\r\nContent-Disposition: form-data; name="imageSlot"\r\n\r\nrequired_primary\r\n`,
        )
      ).statusCode,
    ).toBe(400);
    expect((await upload("intake-invalid-file-001", Buffer.from("not an image"))).statusCode).toBe(
      400,
    );
  });
});
