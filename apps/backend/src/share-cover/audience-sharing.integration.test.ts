import "reflect-metadata";
import { createHash, randomUUID } from "node:crypto";
import { resolve } from "node:path";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { Pool } from "pg";
import sharp from "sharp";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { Module } from "@nestjs/common";
import { NestFactory } from "@nestjs/core";
import { FastifyAdapter, type NestFastifyApplication } from "@nestjs/platform-fastify";
import { isAdminDailyImageSet } from "@five/api-contract/runtime";
import { DeterministicDraftGenerator } from "../content-production/deterministic-draft.generator";
import { ContentReleaseService } from "../content-release/content-release.service";
import { PostgresContentReleaseStore } from "../content-release/postgres-content-release.store";
import type { StoredDraftImageAsset } from "../daily-images/daily-image-asset.store";
import { DailyImageAssetService } from "../daily-images/daily-image-asset.service";
import { LocalBinaryImageAssetStore } from "../daily-images/local-binary-image-asset.store";
import { ContentLifecycleService } from "../content-lifecycle/content-lifecycle.service";
import type { ContentLifecycleStore } from "../content-lifecycle/content-lifecycle.store";
import { PostgresContentLifecycleStore } from "../content-lifecycle/postgres-content-lifecycle.store";
import { prepareImmediatePublicationModules } from "../content-lifecycle/immediate-publication-modules";
import { PostgresPublishedContentReader } from "../today/postgres-published-content.reader";
import { DailyContentService } from "../today/daily-content.service";
import { RequestContextResolver } from "../request-context/request-context-resolver";
import { PublicContentContextResolver } from "../public-content/public-content-context-resolver";
import { TodayCachePolicy } from "../today/today-cache-policy";
import { FavoritesService } from "../favorites/favorites.service";
import { PostgresFavoritesStore } from "../favorites/favorites.store";
import { LocalPosterAssetStore, POSTER_ASSET_STORE } from "../poster/poster-asset.store";
import { PostgresPosterJobRepository } from "../poster/postgres-poster-job.repository";
import { PosterJobService } from "../poster/poster-job.service";
import { PosterWorker } from "../poster/poster-worker";
import { FixedSvgPosterRenderer, StrictPosterImageOriginPolicy } from "../poster/poster-renderer";
import { PosterAssetController } from "../poster/poster-asset.controller";
import { PosterJobController } from "../poster/poster-job.controller";
import { ShareCoverService } from "./share-cover.service";
import { ShareCoverWorker } from "./share-cover.worker";
import { ShareCoverRenderer } from "./share-cover-renderer";
import { ShareCoverController } from "./share-cover.controller";
import { MiniProgramPosterController } from "./mini-program-poster.controller";
import { posterScene, posterSceneDate, posterSceneAudience } from "./mini-program-code";
const fortuneDate = "2026-08-03";
const now = "2026-08-03T04:00:00.000Z";
const audiences = [
  { code: "adult_women", label: "成年女性" },
  { code: "adult_men", label: "成年男性" },
] as const;
const slots = ["required_primary", "required_alternative", "optional"] as const;

function fixture(prefix: string, reviewed = false) {
  const modules = new DeterministicDraftGenerator().generate(fortuneDate, audiences);
  const draftId = `draft-${prefix}`;
  const candidates = audiences.flatMap((audience) =>
    slots.map((imageSlot): StoredDraftImageAsset => {
      const assetId = `${prefix}-${audience.code}-${imageSlot}`;
      const sha256 = createHash("sha256").update(assetId).digest("hex");
      return {
        audience,
        asset: {
          aiLabelStatus: reviewed ? "complete" : "pending",
          altText: `${audience.label}穿搭`,
          assetId,
          declaredModel: "fixture-only",
          fileUrl: `https://images.example.com/${assetId}.png`,
          generatedAt: now,
          generationMethod: "external_tool",
          height: 1600,
          manualReview: reviewed
            ? {
                aiLabelCompliance: "passed",
                colorAndCopyConsistency: "passed",
                garmentAndPersonIntegrity: "passed",
                mobileAndWechatPreview: "passed",
                notes: "隔离集成测试检查通过。",
                reviewId: `review-${assetId}`,
                reviewedAt: now,
                reviewerAccountId: "operator-channel-freeze",
                rightsAndIdentityRisk: "passed",
                scenarioAndImitability: "passed",
              }
            : null,
          mediaType: "image/png",
          promptVersion: "fixture-v1",
          reproductionReference: `source-${assetId}`,
          reviewStatus: reviewed ? "approved" : "pending",
          rightsRecordIds: [`rights-${assetId}`],
          rightsStatus: reviewed ? "cleared" : "pending",
          sha256,
          sourceMaterialReferences: [`source-${assetId}`],
          sourceType: "ai_generated",
          width: 1200,
        },
        draftId,
        fortuneDate,
        imageSlot,
        reviewLocked: false,
        selectionSource: "manual_selection",
        selectedForSlot: true,
        storageKey: `${sha256.slice(0, 2)}/${sha256}.png`,
        uploadedAt: now,
      };
    }),
  );
  return { modules, candidates, draftId };
}

async function seed(store: ContentLifecycleStore, data: ReturnType<typeof fixture>) {
  await store.transaction(async (transaction) => {
    await transaction.insertDraft({
      draft: {
        createdAt: now,
        draftId: data.draftId,
        draftRevision: 1,
        fortuneDate,
        modules: data.modules,
        state: "draft",
        updatedAt: now,
      },
      submittedContentVersion: null,
    });
    for (const candidate of data.candidates) {
      await transaction.insertDraftImageAsset(candidate);
      await transaction.selectDraftImageAssetForSlot({
        audience: candidate.audience,
        actorId: "operator-channel-freeze",
        assetId: candidate.asset.assetId,
        draftId: data.draftId,
        imageSlot: candidate.imageSlot!,
        reason: "选择频道素材",
        requestId: `request-${candidate.asset.assetId}`,
        selectedAt: now,
        selectionSource: "manual_selection",
      });
    }
  });
}

async function freeze(store: ContentLifecycleStore, data: ReturnType<typeof fixture>) {
  const prepared = prepareImmediatePublicationModules(data.modules, data.candidates);
  expect(prepared).not.toBeNull();
  await seed(store, data);
  const service = new ContentLifecycleService(store, { now: () => new Date(now) });
  const request = {
    actorId: "system:auto-publication-worker",
    draftId: data.draftId,
    expectedDraftRevision: 1,
    idempotencyKey: `submit-${data.draftId}`,
    requestId: `request-${data.draftId}`,
  };
  const submitted = await service.submitAutomaticProductionDraft(request);
  expect(submitted).toMatchObject({ kind: "submitted", result: { state: "approved" } });
  if (submitted.kind !== "submitted") throw new Error("channel freeze failed");
  await expect(service.submitAutomaticProductionDraft(request)).resolves.toEqual({
    kind: "existing",
    result: submitted.result,
  });
  const view = await store.readVersionView(submitted.result.contentVersion);
  const imageSet = await store.readDailyImageSet(submitted.result.contentVersion);
  expect(view).not.toBeNull();
  expect(imageSet).not.toBeNull();
  if (view === null || imageSet === null) throw new Error("frozen channel facts missing");
  expect(isAdminDailyImageSet(imageSet)).toBe(true);
  expect(imageSet.assets).toHaveLength(6);
  expect(imageSet.slots).toHaveLength(6);
  expect(new Set(imageSet.slots.map((slot) => slot.lookId)).size).toBe(6);
  for (const audience of audiences) {
    expect(imageSet.slots.filter((slot) => slot.audience?.code === audience.code)).toHaveLength(3);
  }
  expect(view.version.snapshot.audience_channels).toHaveLength(2);
  return { view, imageSet, submitted };
}

const databaseUrl = process.env.FIVE_AUDIENCE_SHARING_TEST_DATABASE_URL;
const describeDatabase = databaseUrl === undefined ? describe.skip : describe;

describeDatabase("real published audience favorites and sharing", () => {
  let pool: Pool;
  let app: NestFastifyApplication;
  let directory: string;
  let published: PostgresPublishedContentReader;
  let imageService: DailyImageAssetService;
  let version: string;
  let fixtureData: ReturnType<typeof fixture>;
  let favorites: FavoritesService;
  let covers: ShareCoverService;
  let jobs: PosterJobService;
  let worker: PosterWorker;
  let coverWorker: ShareCoverWorker;
  const userId = randomUUID();
  const clock = { now: () => new Date(now) };
  const resolver = new RequestContextResolver(clock);
  const renders = vi.fn();
  beforeAll(async () => {
    const target = new URL(databaseUrl!);
    if (!target.pathname.includes("test") || !["localhost", "127.0.0.1"].includes(target.hostname))
      throw Error("Isolated local test database required");
    const { runner } = await import("node-pg-migrate");
    await runner({
      databaseUrl: databaseUrl!,
      dir: resolve(process.cwd(), "migrations"),
      direction: "up",
      migrationsTable: "pgmigrations",
      log: () => undefined,
    });
    pool = new Pool({ connectionString: databaseUrl, max: 4 });
    const store = new PostgresContentLifecycleStore(pool);
    fixtureData = fixture("audience-sharing", true);
    const frozen = await freeze(store, fixtureData);
    version = frozen.submitted.result.contentVersion;
    imageService = new DailyImageAssetService(store, new LocalBinaryImageAssetStore(), clock);
    const release = new ContentReleaseService(new PostgresContentReleaseStore(pool), clock);
    expect(
      (
        await release.publish({
          actorId: "sharing-test",
          contentVersion: version,
          expectedActiveContentVersion: null,
          expectedLifecycleRevision: frozen.view.projection.revision,
          idempotencyKey: "publish-audience-sharing",
          reason: "隔离验证",
          requestId: "publish-audience-sharing",
        })
      ).kind,
    ).toBe("applied");
    published = new PostgresPublishedContentReader(pool);
    const reader = new DailyContentService(
      resolver,
      new PublicContentContextResolver(),
      published,
      new TodayCachePolicy(),
    );
    await pool.query(
      "INSERT INTO wechat_users(user_id,app_id,open_id,created_at,last_login_at) VALUES($1,'sharing-test',$2,now(),now())",
      [userId, userId],
    );
    favorites = new FavoritesService(new PostgresFavoritesStore(pool), reader, clock);
    directory = await mkdtemp(resolve(tmpdir(), "five-audience-sharing-"));
    const assets = new LocalPosterAssetStore(resolve(directory, "posters"));
    const coverAssets = new LocalPosterAssetStore(resolve(directory, "covers"));
    covers = new ShareCoverService(reader, coverAssets, "audience-test-scope");
    coverWorker = new ShareCoverWorker(
      async () =>
        [undefined, "women", "men"].map((audience) => ({
          date: fortuneDate,
          version,
          ...(audience === "women" || audience === "men" ? { audience } : {}),
        })),
      covers,
      coverAssets,
      new ShareCoverRenderer(),
      {
        scope: "audience-test-scope",
        generate: async () =>
          sharp({ create: { width: 430, height: 430, channels: 3, background: "white" } })
            .png()
            .toBuffer(),
      },
    );
    jobs = new PosterJobService(
      new PostgresPosterJobRepository(pool),
      published,
      resolver,
      randomUUID,
      "https://five.example.com",
    );
    const png = await sharp({
      create: { width: 1200, height: 1600, channels: 3, background: "white" },
    })
      .png()
      .toBuffer();
    const renderer = new FixedSvgPosterRenderer(
      async (url) => {
        renders(url);
        const response = new Response(new Uint8Array(png), {
          headers: { "content-type": "image/png" },
        });
        Object.defineProperty(response, "url", { value: String(url) });
        return response;
      },
      new StrictPosterImageOriginPolicy(["https://images.example.com"]),
    );
    worker = new PosterWorker(
      new PostgresPosterJobRepository(pool),
      published,
      renderer,
      assets,
      "http://localhost/api/v1/poster-assets/",
      "audience-test",
    );
    @Module({
      controllers: [
        ShareCoverController,
        MiniProgramPosterController,
        PosterAssetController,
        PosterJobController,
      ],
      providers: [
        { provide: ShareCoverService, useValue: covers },
        { provide: POSTER_ASSET_STORE, useValue: assets },
        { provide: PosterJobService, useValue: jobs },
      ],
    })
    class TestModule {}
    app = await NestFactory.create<NestFastifyApplication>(TestModule, new FastifyAdapter(), {
      logger: false,
    });
    await app.init();
  }, 30000);
  afterAll(async () => {
    await app?.close();
    await pool?.end();
    if (directory) await rm(directory, { recursive: true, force: true });
  });

  it("saves and reads the global men's look through the actual same-version public channel", async () => {
    const men = (await published.findActiveByFortuneDate(fortuneDate, "men"))!;
    const women = (await published.findActiveByFortuneDate(fortuneDate, "women"))!;
    expect(men.versions.contentVersion).toBe(women.versions.contentVersion);
    expect(men.looks[0]!.lookId).not.toBe(women.looks[0]!.lookId);
    expect(await favorites.save(userId, fortuneDate, men.looks[0]!.lookId, version)).toBe("saved");
    expect((await favorites.list(userId, 0)).items[0]!.preview?.imageUrl).toContain("adult_men");
    expect(
      await favorites.save(userId, fortuneDate, men.looks[0]!.lookId, "previous-version"),
    ).toBe("changed");
  });

  it("keeps real PNG covers, mini codes and poster entry channels separate while legacy remains readable", async () => {
    expect(await coverWorker.runOne()).toEqual({ generated: 9, failed: 0 });
    for (const audience of [undefined, "women", "men"] as const) {
      const query = audience === undefined ? "" : `?audience=${audience}`;
      for (const endpoint of [
        `/api/v1/share-covers/${fortuneDate}/${version}/friend`,
        `/api/v1/mini-program-posters/${fortuneDate}/${version}`,
      ]) {
        const response = await app.inject({ url: endpoint + query });
        expect(response.statusCode).toBe(200);
        expect((await sharp(response.rawPayload).metadata()).format).toBe("png");
      }
      const scene = posterScene(fortuneDate, version, audience);
      expect(scene.length).toBeLessThanOrEqual(32);
      expect(posterSceneDate(scene)).toBe(fortuneDate);
      expect(posterSceneAudience(scene)).toBe(audience);
      const response = await app.inject({ url: `/api/v1/mini-program-poster-entries/${scene}` });
      expect(response.statusCode).toBe(200);
      expect(response.json().audience).toBe(audience);
      if (audience)
        expect(
          response
            .json()
            .content.looks.every(
              (look: { audience: { code: string } }) =>
                look.audience.code === `adult_${audience === "men" ? "men" : "women"}`,
            ),
        ).toBe(true);
    }
    expect(
      (
        await app.inject({
          url: `/api/v1/share-covers/${fortuneDate}/${version}/friend?audience=invalid`,
        })
      ).statusCode,
    ).toBe(404);
  }, 20000);

  it("creates separate persisted jobs and QR entrances, renders the exact requested source, then rejects stopped men's resources", async () => {
    const created = [];
    for (const audience of ["women", "men"] as const) {
      const response = await app.inject({
        method: "POST",
        url: "/api/v1/poster-jobs",
        headers: { "idempotency-key": `poster-sharing-${audience}` },
        payload: { fortuneDate, expectedContentVersion: version, channelId: "organic", audience },
      });
      expect(response.statusCode).toBe(202);
      expect(response.json().audience).toBe(audience);
      created.push(response.json());
      const outcome = await worker.runOne();
      if (outcome !== "ready")
        throw Error(
          JSON.stringify(
            (
              await pool.query("SELECT last_error FROM poster_jobs WHERE job_id=$1", [
                response.json().jobId,
              ])
            ).rows,
          ),
        );
      expect(outcome).toBe("ready");
    }
    const women = (await jobs.get(created[0]!.jobId))!;
    const men = (await jobs.get(created[1]!.jobId))!;
    expect(women.jobId).not.toBe(men.jobId);
    expect(women.assetUrl).not.toBe(men.assetUrl);
    expect(new URL(men.entry!.landingUrl).searchParams.get("audience")).toBe("men");
    expect(new URL(women.entry!.landingUrl).searchParams.get("audience")).toBe("women");
    expect(renders.mock.calls.some(([url]) => String(url).includes("adult_men"))).toBe(true);
    for (const job of [women, men])
      expect((await app.inject({ url: new URL(job.assetUrl!).pathname })).statusCode).toBe(200);
    const maleAssets = fixtureData.candidates.filter(
      (candidate) =>
        candidate.audience?.code === "adult_men" && candidate.imageSlot === "required_primary",
    );
    for (const candidate of maleAssets) {
      const view = await new PostgresContentLifecycleStore(pool).readVersionView(version);
      expect(
        (
          await imageService.withdrawVersionAsset({
            expectedActiveContentVersion: version,
            actorId: "sharing-test",
            assetId: candidate.asset.assetId,
            contentVersion: version,
            expectedLifecycleRevision: view!.projection.revision,
            idempotencyKey: `withdraw-${candidate.asset.assetId}`,
            reason: "隔离验证男装图片下线",
            requestId: `withdraw-${candidate.asset.assetId}`,
          })
        ).kind,
      ).toBe("withdrawn");
    }
    expect((await app.inject({ url: new URL(men.assetUrl!).pathname })).statusCode).toBe(404);
    expect((await app.inject({ url: new URL(women.assetUrl!).pathname })).statusCode).toBe(200);
    expect(
      await covers.content(fortuneDate, version, "men"),
      JSON.stringify(await published.findActiveByFortuneDate(fortuneDate, "men")),
    ).not.toBeNull();
    expect(
      (
        await app.inject({
          url: `/api/v1/mini-program-posters/${fortuneDate}/${version}?audience=men`,
        })
      ).statusCode,
    ).toBe(200);
    expect(
      (
        await app.inject({
          url: `/api/v1/share-covers/${fortuneDate}/${version}/friend?audience=men`,
        })
      ).statusCode,
    ).toBe(200);
    expect(
      (
        await app.inject({
          url: `/api/v1/mini-program-poster-entries/${posterScene(fortuneDate, version, "men")}`,
        })
      ).statusCode,
    ).toBe(200);
    expect((await favorites.list(userId, 0)).items[0]!.preview?.imageUrl).not.toContain(
      "required_primary",
    );
    expect(
      (
        await app.inject({
          url: `/api/v1/share-covers/${fortuneDate}/${version}/friend?audience=women`,
        })
      ).statusCode,
    ).toBe(200);
  }, 30000);
});
