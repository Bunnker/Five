import { ContentAutoPublicationWorker } from "./content-auto-publication.worker";
import { ContentReleaseWorker } from "../content-release/content-release.worker";
import { evaluateContentPreflight } from "../content-lifecycle/content-preflight";
import { prepareImmediatePublicationModules } from "../content-lifecycle/immediate-publication-modules";
import { ContentReleaseService } from "../content-release/content-release.service";
import { PostgresContentReleaseStore } from "../content-release/postgres-content-release.store";
import { ContentLifecycleService } from "../content-lifecycle/content-lifecycle.service";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import type { components } from "@five/api-contract";
import { isAdminImageAsset } from "@five/api-contract/runtime";
import { Pool, type PoolClient } from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { PostgresContentLifecycleStore } from "../content-lifecycle/postgres-content-lifecycle.store";
import { DeterministicDraftGenerator } from "../content-production/deterministic-draft.generator";
import { OutfitLibraryService } from "../outfit-library/outfit-library.service";
import { OutfitLibraryCursor } from "../outfit-library/outfit-library.tokens";
import type {
  LibraryResult,
  LibraryWriteContext,
  OutfitPlan,
} from "../outfit-library/outfit-library.types";
import { isOutfitSchema } from "../outfit-library/outfit-library.validation";
import { PostgresOutfitLibraryStore } from "../outfit-library/postgres-outfit-library.store";

import { AutomaticContentProductionService } from "../content-production/content-production.service";
import { PostgresContentProductionStore } from "../content-production/postgres-content-production.store";
import { ContentProductionWorker } from "../content-production/content-production.worker";
import { RequestContextResolver } from "../request-context/request-context-resolver";
import { PublicContentContextResolver } from "../public-content/public-content-context-resolver";
const databaseUrl = process.env.FIVE_CHANNEL_FREEZE_TEST_DATABASE_URL;
const describeDatabase = databaseUrl === undefined ? describe.skip : describe;
const now = "2026-10-13T06:00:00.000Z";
const women = { code: "adult_women", label: "成年女性" } as const;
const men = { code: "adult_men", label: "成年男性" } as const;
const audiences = [women, men] as const;
type Audience = (typeof audiences)[number];
type Asset = components["schemas"]["AdminImageAsset"];
const fixtures = JSON.parse(
  readFileSync(resolve(process.cwd(), "../../docs/api/examples/outfit-library.json"), "utf8"),
) as Record<string, { example: { value: unknown } }>;
function fixture(name: string): unknown {
  return structuredClone(fixtures[name]!.example.value);
}
function ok<T>(result: LibraryResult<T>): Extract<LibraryResult<T>, { kind: "ok" }> {
  expect(result.kind, JSON.stringify(result)).toBe("ok");
  if (result.kind !== "ok") throw new Error(JSON.stringify(result));
  return result;
}
function asset(id: string): Asset {
  const value: Asset = {
    assetId: id,
    fileUrl: `https://synthetic.example/${id}.png`,
    width: 900,
    height: 1200,
    mediaType: "image/png",
    altText: "隔离数据库的合成穿搭素材，无真实图像或供应商调用",
    sha256: createHash("sha256").update(id).digest("hex"),
    sourceType: "licensed",
    generationMethod: "owned_upload",
    declaredModel: null,
    promptVersion: null,
    generatedAt: null,
    reproductionReference: null,
    sourceMaterialReferences: [`synthetic-source-${id}`],
    rightsRecordIds: [`rights-${id}`],
    reviewStatus: "approved",
    rightsStatus: "cleared",
    aiLabelStatus: "not_applicable",
    manualReview: {
      reviewId: `review-${id}`,
      reviewerAccountId: "channel-selection-test",
      reviewedAt: now,
      notes: "仅为隔离集成测试构造检查事实",
      colorAndCopyConsistency: "passed",
      garmentAndPersonIntegrity: "passed",
      rightsAndIdentityRisk: "passed",
      scenarioAndImitability: "passed",
      mobileAndWechatPreview: "passed",
      aiLabelCompliance: "passed",
    },
  };
  expect(isAdminImageAsset(value)).toBe(true);
  return value;
}

describeDatabase("automatic library reuse from the real rolling Worker entrypoint", () => {
  let pool: Pool;
  let library: OutfitLibraryService;
  const catalog: { plan: OutfitPlan; assets: Asset[] }[] = [];
  let contextId = 0;
  function context(name: string, ifMatch?: string): LibraryWriteContext {
    const key = `automatic-library-${name}-${++contextId}`;
    return {
      actorId: "automatic-library-test",
      requestId: key,
      idempotencyKey: key,
      occurredAt: now,
      ...(ifMatch === undefined ? {} : { ifMatch }),
    };
  }
  async function createCatalog(audience: Audience, variant: number, triple = false) {
    const create = fixture("templateCreate");
    if (!isOutfitSchema("CreateOutfitTemplateRequest", create))
      throw new Error("Invalid template fixture");
    create.definition.audience = audience;
    if (triple) create.definition.formulaKinds = ["triple"];
    create.definition.name = `${audience.label}${variant}衬衫与长裤`;
    create.definition.familyId = `channel_${audience.code}_${variant}`;
    create.definition.parts[0]!.itemName = `${audience.label}${variant}衬衫`;
    const template = ok(await library.createTemplate(create, context(`template-${audience.code}`)));
    const frozen = ok(
      await library.freezeTemplate(
        template.value.templateId,
        fixture("templateFreeze"),
        context(`freeze-${audience.code}`, template.etag!),
      ),
    );
    if (frozen.value.selectedVersion === null) throw new Error("Missing frozen template");
    const planRequest = fixture("planCreate");
    if (!isOutfitSchema("CreateOutfitPlanRequest", planRequest))
      throw new Error("Invalid plan fixture");
    planRequest.templateVersion = frozen.value.selectedVersion.templateVersion;
    planRequest.definition.audience = audience;
    if (triple) {
      planRequest.definition.formulaKind = "triple";
      planRequest.definition.parts[0]!.colors.push({ colorCode: "red", role: "accent" });
    }
    planRequest.definition.name = create.definition.name;
    planRequest.definition.familyId = create.definition.familyId;
    planRequest.definition.parts[0]!.itemName = create.definition.parts[0]!.itemName;
    const plan = ok(await library.createPlan(planRequest, context(`plan-${audience.code}`))).value;
    const images = ["a", "b"].map((suffix) =>
      asset(`catalog-${audience.code}-${variant}-${suffix}`),
    );
    for (const image of images) {
      await pool.query(
        "INSERT INTO daily_image_assets(asset_id,storage_key,sha256,asset_json,uploaded_at) VALUES($1,$2,$3,$4::jsonb,$5)",
        [
          image.assetId,
          `${image.sha256.slice(0, 2)}/${image.sha256}.png`,
          image.sha256,
          JSON.stringify(image),
          now,
        ],
      );
      const read = ok(await library.getImage(image.assetId));
      const profile = fixture("profileSave");
      if (!isOutfitSchema("SaveOutfitImageProfileRequest", profile))
        throw new Error("Invalid profile fixture");
      profile.definition.planVersions = [plan.planVersion];
      profile.definition.parts = structuredClone(plan.definition.parts);
      profile.definition.imageGroupId = `group-${image.assetId}`;
      const saved = ok(
        await library.saveImage(
          image.assetId,
          profile,
          context(`profile-${image.assetId}`, read.etag!),
        ),
      );
      expect(saved.value.reuseEligibility).toEqual({ eligible: true, reasons: [] });
    }
    catalog.push({ plan, assets: images });
  }

  beforeAll(async () => {
    const target = new URL(databaseUrl!);
    if (!target.pathname.includes("test") || !["localhost", "127.0.0.1"].includes(target.hostname))
      throw new Error("Requires isolated local test database");
    const { runner } = await import("node-pg-migrate");
    await runner({
      databaseUrl: databaseUrl!,
      dir: resolve(process.cwd(), "migrations"),
      direction: "up",
      migrationsTable: "pgmigrations",
      log: () => undefined,
    });
    pool = new Pool({ connectionString: databaseUrl, max: 3 });
    library = new OutfitLibraryService(
      new PostgresOutfitLibraryStore(
        pool,
        new OutfitLibraryCursor((payload) =>
          createHash("sha256").update(`synthetic-test-signing:${payload}`).digest(),
        ),
        () => false,
      ),
    );
    for (const audience of audiences)
      for (let index = 0; index < 3; index++) await createCatalog(audience, index);
    const source = prepareImmediatePublicationModules(
      new DeterministicDraftGenerator().generate("2026-09-01"),
      catalog.slice(0, 3).map((entry, index) => ({
        asset: entry.assets[0]!,
        draftId: "synthetic-rights-source",
        fortuneDate: "2026-09-01",
        imageSlot: (["required_primary", "required_alternative", "optional"] as const)[index]!,
        reviewLocked: true,
        selectedForSlot: true,
        selectionSource: "manual_selection" as const,
        storageKey: `synthetic/${entry.assets[0]!.assetId}.png`,
        uploadedAt: now,
      })),
    );
    if (source === null || source.visual_and_rights === null)
      throw new Error("Invalid synthetic rights source");
    const assets = catalog.flatMap((entry) => entry.assets);
    const rightsRecords = assets.map((image) => ({
      rightsRecordId: image.rightsRecordIds[0]!,
      kind: "internal_record" as const,
      reference: `synthetic-approved-proof-${image.assetId}`,
      recordedAt: now,
    }));
    source.visual_and_rights.assets = assets;
    source.visual_and_rights.rightsRecords = rightsRecords;
    expect(isOutfitSchema("DraftModules", source)).toBe(true);
    // Synthetic pre-existing source records let projection trace cleared rights.
    await pool.query(
      `INSERT INTO content_drafts(draft_id,fortune_date,draft_revision,modules,created_at,updated_at) VALUES('synthetic-rights-source','2026-09-01',1,$1::jsonb,$2,$2)`,
      [JSON.stringify(source), now],
    );
  });
  afterAll(async () => pool?.end());
  function service() {
    return new AutomaticContentProductionService(new PostgresContentProductionStore(pool), {
      now: () => new Date(now),
    });
  }
  it("reserves six exact plans with zero image jobs, repeats without churn and protects a submitted date", async () => {
    const production = service();
    const worker = new ContentProductionWorker(
      production,
      new RequestContextResolver({ now: () => new Date(now) }),
      new PublicContentContextResolver(),
    );
    const disabledPlan = catalog.find(
      (entry) => entry.plan.definition.audience.code === "adult_men",
    )!.plan;
    const templateId = (
      await pool.query<{ template_id: string }>(
        "SELECT template_id FROM outfit_template_versions WHERE template_version=$1",
        [disabledPlan.templateVersion],
      )
    ).rows[0]!.template_id;
    const initialTemplate = ok(await library.getTemplate(templateId));
    const disabled = ok(
      await library.setTemplateAvailability(
        templateId,
        { enabled: false, reason: "隔离测试暂缺一个男装家族" },
        context("disable", initialTemplate.etag!),
      ),
    );
    await worker.runWindow();
    const partial = (await production.list()).items.find(
      (item) => item.fortuneDate === "2026-10-13",
    )!;
    const partialUses = (
      await pool.query(
        "SELECT use_id,plan_version,asset_id FROM daily_outfit_uses WHERE draft_id=$1 AND status='reserved' ORDER BY use_id",
        [partial.draftId],
      )
    ).rows;
    expect(partialUses).toHaveLength(5);
    ok(
      await library.setTemplateAvailability(
        templateId,
        { enabled: true, reason: "隔离测试恢复库存验证补缺" },
        context("enable", disabled.etag!),
      ),
    );
    await worker.runWindow();
    expect(
      (
        await pool.query(
          "SELECT use_id,plan_version,asset_id FROM daily_outfit_uses WHERE draft_id=$1 AND status='reserved' ORDER BY use_id",
          [partial.draftId],
        )
      ).rows,
    ).toEqual(expect.arrayContaining(partialUses));
    const first = (await production.list()).items.find(
      (item) => item.fortuneDate === "2026-10-13",
    )!;
    expect(first).toMatchObject({
      imagePreparationMode: "library_reuse",
      completedImageSlots: 0,
      pendingImageSlots: 0,
      requiredGenerationComplete: false,
      requiredImagesReady: true,
      optionalImageStatus: "ready",
      status: "awaiting_review",
    });
    expect(first.imageSlots).toHaveLength(6);
    expect(
      first.imageSlots.every(
        (slot) => slot.status === "ready" && !slot.canRetry && slot.attempts === 0,
      ),
    ).toBe(true);
    expect(
      (await pool.query("SELECT count(*)::int AS count FROM daily_content_image_jobs")).rows[0]
        .count,
    ).toBe(0);
    const selected = (
      await pool.query(
        "SELECT use_id,plan_version,asset_id,audience_code,image_slot FROM daily_outfit_uses WHERE draft_id=$1 ORDER BY use_id",
        [first.draftId],
      )
    ).rows;
    expect(selected).toHaveLength(6);
    const lifecycle = new PostgresContentLifecycleStore(pool);
    const draft = (await lifecycle.findDraft(first.draftId))!;
    for (const channel of draft.modules.audience_channels!)
      for (const look of channel.visual_and_rights.looks) {
        const use = selected.find(
          (row) => row.audience_code === channel.audience.code && row.image_slot === look.imageSlot,
        );
        expect(look.coverAssetId).toBe(use.asset_id);
        expect(look.title).toBe(
          catalog.find((entry) => entry.plan.planVersion === use.plan_version)!.plan.definition
            .name,
        );
      }
    await worker.runWindow();
    expect(
      (
        await pool.query(
          "SELECT use_id,plan_version,asset_id,audience_code,image_slot FROM daily_outfit_uses WHERE draft_id=$1 ORDER BY use_id",
          [first.draftId],
        )
      ).rows,
    ).toEqual(selected);
    expect(
      draft.modules.audience_channels?.flatMap((channel) => channel.visual_and_rights.looks),
    ).toHaveLength(6);
    expect(
      await lifecycle.transaction((transaction) =>
        transaction.hasUnreadyOutfitSelection(first.draftId),
      ),
    ).toBe(false);
    for (const channel of draft.modules.audience_channels!) {
      expect(channel.copy_and_formula.outfitFormulas.map((formula) => formula.kind)).toEqual([
        "dual",
        "dual",
        "dual",
      ]);
      const scoped = {
        ...draft.modules,
        copy_and_formula: channel.copy_and_formula,
        visual_and_rights: channel.visual_and_rights,
        poster_consistency: {
          ...draft.modules.poster_consistency!,
          sampleAssetId: channel.visual_and_rights.looks[0]!.coverAssetId,
        },
      };
      delete scoped.audience_channels;
      expect(
        evaluateContentPreflight(scoped, [], "2026-10-13")
          .filter((check) => ["copy_and_formula", "reference_integrity"].includes(check.code))
          .every((check) => check.status === "passed"),
      ).toBe(true);
      const broken = structuredClone(scoped);
      broken.visual_and_rights!.looks[0]!.formulaId = "missing-formula";
      expect(
        evaluateContentPreflight(broken, [], "2026-10-13").find(
          (check) => check.code === "reference_integrity",
        )?.status,
      ).toBe("failed");
      const wrong = structuredClone(scoped);
      wrong.copy_and_formula!.outfitFormulas[0]!.slots[0]!.tierCode = "bu_li";
      expect(
        evaluateContentPreflight(wrong, [], "2026-10-13").find(
          (check) => check.code === "copy_and_formula",
        )?.status,
      ).toBe("failed");
    }
    const prepared = prepareImmediatePublicationModules(
      draft.modules,
      await lifecycle.listDraftImageAssets(first.draftId),
    );
    expect(prepared).not.toBeNull();
    expect(Object.values(prepared!).filter((value) => value === null)).toEqual([]);
    const frozen = await new ContentLifecycleService(lifecycle, {
      now: () => new Date(now),
    }).submitAutomaticProductionDraft({
      actorId: "automatic-library-test",
      draftId: first.draftId,
      expectedDraftRevision: draft.draftRevision,
      idempotencyKey: "synthetic-freeze-library",
      requestId: "synthetic-freeze-library",
    });
    expect(frozen.kind, JSON.stringify(frozen)).toBe("submitted");
    const afterFreeze = (await lifecycle.findDraft(first.draftId))!;
    await worker.runWindow();
    expect(await lifecycle.findDraft(first.draftId)).toEqual(afterFreeze);
    if (frozen.kind !== "submitted") throw new Error("Missing frozen version");
    const view = (await lifecycle.readVersionView(frozen.result.contentVersion))!;
    const releaseStore = new PostgresContentReleaseStore(pool);
    const release = new ContentReleaseService(releaseStore, { now: () => new Date(now) });
    const published = await release.publish({
      actorId: "automatic-library-test",
      contentVersion: frozen.result.contentVersion,
      expectedActiveContentVersion: view.projection.activeContentVersion,
      expectedLifecycleRevision: view.projection.revision,
      idempotencyKey: "publish-synthetic-library",
      reason: "验证隔离数据库实际发布",
      requestId: "publish-synthetic-library",
    });
    expect(published.kind).toBe("applied");
    // Simulate pre-existing published content created outside automatic production.
    await pool.query(
      "DELETE FROM daily_content_production_idempotency WHERE fortune_date='2026-10-13'",
    );
    await pool.query(
      "DELETE FROM daily_content_image_slot_currents WHERE fortune_date='2026-10-13'",
    );
    await pool.query("DELETE FROM daily_content_productions WHERE fortune_date='2026-10-13'");
    await worker.runWindow();
    expect(
      (
        await pool.query(
          "SELECT count(*)::int AS count FROM daily_content_productions WHERE fortune_date='2026-10-13'",
        )
      ).rows[0].count,
    ).toBe(0);
    expect((await releaseStore.readProjection("2026-10-13"))?.activeContentVersion).toBe(
      frozen.result.contentVersion,
    );
    expect(await lifecycle.findDraft(first.draftId)).toEqual(afterFreeze);
  });
  it("reports empty inventory without enqueuing paid generation and retries the same draft", async () => {
    const production = service();
    const input = {
      actorId: "automatic-library-test",
      fortuneDate: "2026-12-02",
      audiences,
      imagePreparationMode: "library_reuse" as const,
      idempotencyKey: "empty-library-date-v1",
      requestId: "empty-library-date-v1",
    };
    const first = await production.ensureDay(input);
    expect(first.kind).toBe("accepted");
    if (first.kind !== "accepted") throw new Error("Missing production");
    expect(first.production).toMatchObject({
      status: "failed",
      requiredImagesReady: false,
      completedImageSlots: 0,
      pendingImageSlots: 0,
    });
    expect(first.production.lastError).toContain("图库缺口");
    const retry = await production.ensureDay(input);
    expect(retry).toMatchObject({
      kind: "existing",
      production: { draftId: first.production.draftId },
    });
    expect(
      (await pool.query("SELECT count(*)::int AS count FROM daily_content_image_jobs")).rows[0]
        .count,
    ).toBe(0);
  });
  it("waits for a missing real library third before the deadline and publishes the honest safe pair afterward", async () => {
    // Release only synthetic unsubmitted reservations from earlier window runs;
    // the published October history remains as rotation evidence.
    await pool.query(
      "UPDATE daily_outfit_uses SET status='released',revision=revision+1 WHERE status='reserved'",
    );
    const malePlan = catalog.find(
      (entry) => entry.plan.definition.audience.code === "adult_men",
    )!.plan;
    const templateId = (
      await pool.query<{ template_id: string }>(
        "SELECT template_id FROM outfit_template_versions WHERE template_version=$1",
        [malePlan.templateVersion],
      )
    ).rows[0]!.template_id;
    const template = ok(await library.getTemplate(templateId));
    ok(
      await library.setTemplateAvailability(
        templateId,
        { enabled: false, reason: "隔离测试缺少第三个男装家族" },
        context("fallback-disable", template.etag!),
      ),
    );
    let clockNow = new Date("2026-11-29T04:59:00.000Z");
    const production = new AutomaticContentProductionService(
      new PostgresContentProductionStore(pool),
      { now: () => clockNow },
    );
    const ensured = await production.ensureDay({
      actorId: "automatic-library-test",
      fortuneDate: "2026-11-30",
      audiences,
      imagePreparationMode: "library_reuse",
      idempotencyKey: "library-real-fallback",
      requestId: "library-real-fallback",
    });
    expect(ensured).toMatchObject({
      kind: "accepted",
      production: {
        status: "awaiting_review",
        requiredImagesReady: true,
        optionalImageStatus: "failed",
      },
    });
    if (ensured.kind !== "accepted") throw new Error("Missing fallback draft");
    const lifecycleStore = new PostgresContentLifecycleStore(pool);
    const lifecycle = new ContentLifecycleService(lifecycleStore, { now: () => clockNow });
    const releaseStore = new PostgresContentReleaseStore(pool);
    const release = new ContentReleaseService(releaseStore, { now: () => clockNow });
    const auto = new ContentAutoPublicationWorker(
      lifecycleStore,
      lifecycle,
      release,
      releaseStore,
      production,
      { now: () => clockNow },
    );
    expect(await auto.runWindow()).toMatchObject({ waiting: 2, published: 0, scheduled: 0 });
    expect((await lifecycleStore.findDraft(ensured.production.draftId))!.state).toBe("draft");
    clockNow = new Date("2026-11-29T05:00:00.000Z");
    expect(await auto.runWindow()).toMatchObject({ failed: 0, waiting: 1, scheduled: 1 });
    const scheduled = (await releaseStore.readProjection("2026-11-30"))!;
    clockNow = new Date("2026-11-29T10:00:00.000Z");
    const publisher = new ContentReleaseWorker(
      releaseStore,
      release,
      { now: () => clockNow },
      { nextAttemptToken: () => "fallback-publish-attempt", workerId: "fallback-publisher" },
    );
    expect(await publisher.runOne()).toBe("published");
    expect((await releaseStore.readProjection("2026-11-30"))?.activeContentVersion).toBe(
      scheduled.scheduledContentVersion,
    );
    const imageSet = (await lifecycleStore.readDailyImageSet(scheduled.scheduledContentVersion!))!;
    expect(imageSet.slots.filter((slot) => slot.audience?.code === "adult_men")).toHaveLength(2);
    const version = (await lifecycleStore.readVersionView(scheduled.scheduledContentVersion!))!;
    const channel = version.version.snapshot.audience_channels!.find(
      (entry) => entry.audience.code === "adult_men",
    )!;
    expect(channel.visual_and_rights.looks).toHaveLength(2);
    const lookIds = new Set(channel.visual_and_rights.looks.map((look) => look.lookId));
    expect(
      channel.copy_and_formula.outfitFormulas
        .flatMap((formula) => formula.lookIds)
        .every((id) => lookIds.has(id)),
    ).toBe(true);
    expect(
      (await pool.query("SELECT count(*)::int AS count FROM daily_content_image_jobs")).rows[0]
        .count,
    ).toBe(0);
  });
  it("keeps primary and third identities when the alternative is missing, waits until deadline and really publishes", async () => {
    // Release only synthetic unsubmitted reservations from earlier window runs;
    // the published October history remains as rotation evidence.
    await pool.query(
      "UPDATE daily_outfit_uses SET status='released',revision=revision+1 WHERE status='reserved'",
    );
    for (const entry of catalog.filter(
      (entry) => entry.plan.definition.audience.code === "adult_men",
    )) {
      const id = (
        await pool.query<{ template_id: string }>(
          "SELECT template_id FROM outfit_template_versions WHERE template_version=$1",
          [entry.plan.templateVersion],
        )
      ).rows[0]!.template_id;
      const current = ok(await library.getTemplate(id));
      if (current.value.enabled)
        ok(
          await library.setTemplateAvailability(
            id,
            { enabled: false, reason: "隔离主加第三测试排除其他男装候选" },
            context(`no-alternative-${id}`, current.etag!),
          ),
        );
    }
    await createCatalog(men, 3, true);
    await createCatalog(men, 4, true);
    const source = (
      await pool.query<{ modules: components["schemas"]["DraftModules"] }>(
        "SELECT modules FROM content_drafts WHERE draft_id='synthetic-rights-source'",
      )
    ).rows[0]!.modules;
    const newAssets = catalog.slice(-2).flatMap((entry) => entry.assets);
    source.visual_and_rights!.assets.push(...newAssets);
    source.visual_and_rights!.rightsRecords.push(
      ...newAssets.map((image) => ({
        rightsRecordId: image.rightsRecordIds[0]!,
        kind: "internal_record" as const,
        reference: `synthetic-approved-proof-${image.assetId}`,
        recordedAt: now,
      })),
    );
    await pool.query(
      "UPDATE content_drafts SET modules=$1::jsonb,draft_revision=draft_revision+1 WHERE draft_id='synthetic-rights-source'",
      [JSON.stringify(source)],
    );
    let clockNow = new Date("2026-09-06T04:59:00.000Z");
    const production = new AutomaticContentProductionService(
      new PostgresContentProductionStore(pool),
      { now: () => clockNow },
    );
    const ensured = await production.ensureDay({
      actorId: "automatic-library-test",
      fortuneDate: "2026-09-07",
      audiences,
      imagePreparationMode: "library_reuse",
      idempotencyKey: "library-primary-third-fallback",
      requestId: "library-primary-third-fallback",
    });
    expect(ensured, JSON.stringify(ensured)).toMatchObject({
      kind: "accepted",
      production: {
        status: "awaiting_review",
        requiredImagesReady: true,
        optionalImageStatus: "ready",
      },
    });
    if (ensured.kind !== "accepted") throw new Error("Missing fallback draft");
    const lifecycleStore = new PostgresContentLifecycleStore(pool);
    const lifecycle = new ContentLifecycleService(lifecycleStore, { now: () => clockNow });
    const releaseStore = new PostgresContentReleaseStore(pool);
    const release = new ContentReleaseService(releaseStore, { now: () => clockNow });
    const auto = new ContentAutoPublicationWorker(
      lifecycleStore,
      lifecycle,
      release,
      releaseStore,
      production,
      { now: () => clockNow },
    );
    expect(await auto.runWindow()).toMatchObject({ scheduled: 0 });
    expect((await lifecycleStore.findDraft(ensured.production.draftId))!.state).toBe("draft");
    clockNow = new Date("2026-09-06T05:00:00.000Z");
    expect(await auto.runWindow()).toMatchObject({ failed: 0, scheduled: 1 });
    const scheduled = (await releaseStore.readProjection("2026-09-07"))!;
    clockNow = new Date("2026-09-06T10:00:00.000Z");
    const publisher = new ContentReleaseWorker(
      releaseStore,
      release,
      { now: () => clockNow },
      {
        nextAttemptToken: () => "primary-third-fallback-attempt",
        workerId: "primary-third-fallback-publisher",
      },
    );
    expect(await publisher.runOne()).toBe("published");
    expect((await releaseStore.readProjection("2026-09-07"))?.activeContentVersion).toBe(
      scheduled.scheduledContentVersion,
    );
    const imageSet = (await lifecycleStore.readDailyImageSet(scheduled.scheduledContentVersion!))!;
    expect(imageSet.slots.filter((slot) => slot.audience?.code === "adult_men")).toHaveLength(2);
    const version = (await lifecycleStore.readVersionView(scheduled.scheduledContentVersion!))!;
    const channel = version.version.snapshot.audience_channels!.find(
      (entry) => entry.audience.code === "adult_men",
    )!;
    expect(channel.visual_and_rights.looks).toHaveLength(2);
    expect(channel.visual_and_rights.looks.map((look) => look.imageSlot).sort()).toEqual([
      "optional",
      "required_primary",
    ]);
    expect(
      imageSet.slots
        .filter((slot) => slot.audience?.code === "adult_men")
        .map((slot) => slot.imageSlot)
        .sort(),
    ).toEqual(["optional", "required_primary"]);
    const lookIds = new Set(channel.visual_and_rights.looks.map((look) => look.lookId));
    expect(
      channel.copy_and_formula.outfitFormulas
        .flatMap((formula) => formula.lookIds)
        .every((id) => lookIds.has(id)),
    ).toBe(true);
    expect(
      (await pool.query("SELECT count(*)::int AS count FROM daily_content_image_jobs")).rows[0]
        .count,
    ).toBe(0);
  });
  it("defers catalogue phantoms imported after parent locks and can select them on the next run", async () => {
    const targetDate = "2026-05-22";
    let importedPlan: OutfitPlan | undefined;
    let injected = false;
    const wrappedPool = {
      connect: async () => {
        const client = await pool.connect();
        return {
          release: () => client.release(),
          query: async (queryText: string, values?: unknown[]) => {
            const result = await client.query(queryText, values);
            if (
              !injected &&
              queryText === "SELECT asset_id FROM daily_image_assets ORDER BY asset_id FOR UPDATE"
            ) {
              injected = true;
              // This import uses separate real PostgreSQL connections while the
              // preparation transaction still holds all pre-existing parent rows.
              await createCatalog(men, 5);
              const imported = catalog[catalog.length - 1]!;
              importedPlan = imported.plan;
              const source = (
                await pool.query<{ modules: components["schemas"]["DraftModules"] }>(
                  "SELECT modules FROM content_drafts WHERE draft_id='synthetic-rights-source'",
                )
              ).rows[0]!.modules;
              source.visual_and_rights!.assets.push(...imported.assets);
              source.visual_and_rights!.rightsRecords.push(
                ...imported.assets.map((image) => ({
                  rightsRecordId: image.rightsRecordIds[0]!,
                  kind: "internal_record" as const,
                  reference: `synthetic-approved-proof-${image.assetId}`,
                  recordedAt: now,
                })),
              );
              await pool.query(
                "UPDATE content_drafts SET modules=$1::jsonb,draft_revision=draft_revision+1 WHERE draft_id='synthetic-rights-source'",
                [JSON.stringify(source)],
              );
            }
            return result;
          },
        } as unknown as PoolClient;
      },
    } as unknown as Pool;
    const preparation = new AutomaticContentProductionService(
      new PostgresContentProductionStore(wrappedPool),
      { now: () => new Date(now) },
    );
    const input = {
      actorId: "automatic-library-test",
      fortuneDate: targetDate,
      audiences,
      imagePreparationMode: "library_reuse" as const,
      idempotencyKey: "library-parent-lock-phantom",
      requestId: "library-parent-lock-phantom",
    };
    const first = await preparation.ensureDay(input);
    expect(injected).toBe(true);
    expect(first.kind).toBe("accepted");
    if (first.kind !== "accepted" || importedPlan === undefined)
      throw new Error("Missing injected catalogue preparation");
    expect(
      first.production.imageSlots.find(
        (slot) => slot.audience?.code === "adult_men" && slot.imageSlot === "required_alternative",
      )?.status,
    ).toBe("failed");
    expect(
      (
        await pool.query(
          "SELECT count(*)::int AS count FROM daily_outfit_uses WHERE draft_id=$1 AND plan_version=$2",
          [first.production.draftId, importedPlan.planVersion],
        )
      ).rows[0].count,
    ).toBe(0);
    const retried = await service().ensureDay(input);
    expect(retried).toMatchObject({
      kind: "existing",
      production: {
        draftId: first.production.draftId,
        optionalImageStatus: "ready",
        requiredImagesReady: true,
      },
    });
    expect(
      (
        await pool.query(
          "SELECT count(*)::int AS count FROM daily_outfit_uses WHERE draft_id=$1 AND plan_version=$2",
          [first.production.draftId, importedPlan.planVersion],
        )
      ).rows[0].count,
    ).toBe(1);
  });
});
