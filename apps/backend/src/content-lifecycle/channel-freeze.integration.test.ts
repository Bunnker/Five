import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { Pool } from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { isAdminDailyImageSet } from "@five/api-contract/runtime";

import { DeterministicDraftGenerator } from "../content-production/deterministic-draft.generator";
import { ContentReleaseService } from "../content-release/content-release.service";
import { PostgresContentReleaseStore } from "../content-release/postgres-content-release.store";
import { DailyImageAssetService } from "../daily-images/daily-image-asset.service";
import type { StoredDraftImageAsset } from "../daily-images/daily-image-asset.store";
import { LocalBinaryImageAssetStore } from "../daily-images/local-binary-image-asset.store";
import { outfitPlanSignature } from "../outfit-library/outfit-library.rules";
import { isOutfitSchema } from "../outfit-library/outfit-library.validation";
import { PostgresPublishedContentReader } from "../today/postgres-published-content.reader";
import { projectPublishedDailyContent } from "../today/published-content-projector";
import { ContentLifecycleService } from "./content-lifecycle.service";
import type { ContentLifecycleStore } from "./content-lifecycle.store";
import { prepareImmediatePublicationModules } from "./immediate-publication-modules";
import { InMemoryContentLifecycleStore } from "./in-memory-content-lifecycle.store";
import { PostgresContentLifecycleStore } from "./postgres-content-lifecycle.store";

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
          fileUrl: null,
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

describe("channel freeze through lifecycle storage", () => {
  it("freezes six selected images and projects both channels from the actual frozen facts", async () => {
    const store = new InMemoryContentLifecycleStore();
    const data = fixture("memory-channel-freeze");
    const { view, imageSet } = await freeze(store, data);
    const version = { ...view.version, state: "published" as const };
    const women = projectPublishedDailyContent(version, imageSet, "women");
    const men = projectPublishedDailyContent(version, imageSet, "men");
    expect(women?.looks).toHaveLength(3);
    expect(men?.looks).toHaveLength(3);
    expect(women?.looks.every((look) => look.audience.code === "adult_women")).toBe(true);
    expect(men?.looks.every((look) => look.audience.code === "adult_men")).toBe(true);
    expect(men?.versions.contentVersion).toBe(women?.versions.contentVersion);
    expect(men?.tiers).toEqual(women?.tiers);
    expect(projectPublishedDailyContent(version, imageSet)?.looks).toEqual(women?.looks);
  });

  it("rejects a duplicate global lookId without freezing a partial version", async () => {
    const store = new InMemoryContentLifecycleStore();
    const data = fixture("duplicate-channel-look");
    const women = data.modules.audience_channels![0]!;
    const men = data.modules.audience_channels![1]!;
    men.copy_and_formula!.outfitFormulas[0]!.lookIds =
      women.copy_and_formula!.outfitFormulas[0]!.lookIds;
    await seed(store, data);
    const service = new ContentLifecycleService(store);
    expect(
      await service.submitAutomaticProductionDraft({
        actorId: "system:auto-publication-worker",
        draftId: data.draftId,
        expectedDraftRevision: 1,
        idempotencyKey: "duplicate-global-channel-look",
        requestId: "request-duplicate-global-channel-look",
      }),
    ).toEqual({ kind: "invalid_state" });
    expect((await store.readVersionListView(fortuneDate)).versions).toHaveLength(0);
    expect((await store.findDraft(data.draftId))?.state).toBe("draft");
  });

  it("does not borrow selected women's images when men's slots are missing", () => {
    const data = fixture("missing-channel-images");
    expect(
      prepareImmediatePublicationModules(
        data.modules,
        data.candidates.filter((candidate) => candidate.audience?.code === "adult_women"),
      ),
    ).toBeNull();
  });

  it("rejects another channel's assets through the standard submit seam too", async () => {
    const store = new InMemoryContentLifecycleStore();
    const data = fixture("wrong-channel-assets");
    const prepared = prepareImmediatePublicationModules(data.modules, data.candidates)!;
    const women = prepared.audience_channels![0]!;
    const men = prepared.audience_channels![1]!;
    men.visual_and_rights.assets = structuredClone(women.visual_and_rights.assets);
    men.visual_and_rights.rightsRecords = structuredClone(women.visual_and_rights.rightsRecords);
    men.visual_and_rights.looks.forEach((look, index) => {
      const other = women.visual_and_rights.looks[index]!;
      look.coverAssetId = other.coverAssetId;
      if (look.imageSlot !== "optional")
        look.fallbackAssetId = other.fallbackAssetId ?? other.coverAssetId;
    });
    data.modules = prepared;
    await seed(store, data);
    const service = new ContentLifecycleService(store);
    expect(
      await service.submitDraft({
        actorId: "operator-channel-freeze",
        draftId: data.draftId,
        expectedDraftRevision: 1,
        idempotencyKey: "wrong-channel-standard-submit",
        requestId: "request-wrong-channel-standard-submit",
      }),
    ).toEqual({ kind: "invalid_state" });
    expect((await store.readVersionListView(fortuneDate)).versions).toHaveLength(0);
  });

  it("materializes channel selections when standard submit has no compatibility visual yet", async () => {
    const store = new InMemoryContentLifecycleStore();
    const data = fixture("standard-channel-freeze");
    expect(data.modules.visual_and_rights).toBeNull();
    await seed(store, data);
    const service = new ContentLifecycleService(store);
    const submitted = await service.submitDraft({
      actorId: "operator-channel-freeze",
      draftId: data.draftId,
      expectedDraftRevision: 1,
      idempotencyKey: "standard-six-slot-freeze",
      requestId: "request-standard-six-slot-freeze",
    });
    expect(submitted).toMatchObject({ kind: "submitted", result: { state: "in_review" } });
    if (submitted.kind !== "submitted") throw new Error("standard channel freeze failed");
    expect((await store.readDailyImageSet(submitted.result.contentVersion))?.slots).toHaveLength(6);
  });

  it("preserves the legacy three-slot snapshot without adding audience metadata", async () => {
    const store = new InMemoryContentLifecycleStore();
    const data = fixture("legacy-channel-freeze");
    delete data.modules.audience_channels;
    data.candidates = data.candidates
      .filter((candidate) => candidate.audience?.code === "adult_women")
      .map((candidate) => {
        const legacy = { ...candidate };
        delete legacy.audience;
        return legacy;
      });
    await seed(store, data);
    const service = new ContentLifecycleService(store);
    const submitted = await service.submitAutomaticProductionDraft({
      actorId: "system:auto-publication-worker",
      draftId: data.draftId,
      expectedDraftRevision: 1,
      idempotencyKey: "legacy-three-slot-freeze",
      requestId: "request-legacy-three-slot-freeze",
    });
    expect(submitted.kind).toBe("submitted");
    if (submitted.kind !== "submitted") throw new Error("legacy freeze failed");
    const imageSet = await store.readDailyImageSet(submitted.result.contentVersion);
    expect(imageSet?.slots).toHaveLength(3);
    expect(imageSet?.slots.every((slot) => !Object.hasOwn(slot, "audience"))).toBe(true);
  });
});

const databaseUrl = process.env.FIVE_CHANNEL_FREEZE_TEST_DATABASE_URL;
const describeDatabase = databaseUrl === undefined ? describe.skip : describe;

describeDatabase("channel freeze PostgreSQL release and public read", () => {
  let pool: Pool;
  beforeAll(async () => {
    const target = new URL(databaseUrl!);
    if (!target.pathname.includes("test") || !["localhost", "127.0.0.1"].includes(target.hostname))
      throw new Error("Channel freeze integration requires an isolated local test database");
    const { runner } = await import("node-pg-migrate");
    await runner({
      databaseUrl: databaseUrl!,
      dir: resolve(process.cwd(), "migrations"),
      direction: "up",
      migrationsTable: "pgmigrations",
      log: () => undefined,
    });
    pool = new Pool({ connectionString: databaseUrl, max: 2 });
  });
  afterAll(async () => pool?.end());

  it("publishes the frozen six-slot version and reads women/men from the real public reader", async () => {
    const store = new PostgresContentLifecycleStore(pool);
    const data = fixture("postgres-channel-freeze", true);
    const { view, imageSet, submitted } = await freeze(store, data);
    const release = new ContentReleaseService(new PostgresContentReleaseStore(pool), {
      now: () => new Date(now),
    });
    const published = await release.publish({
      actorId: "operator-channel-freeze",
      contentVersion: submitted.result.contentVersion,
      expectedActiveContentVersion: null,
      expectedLifecycleRevision: view.projection.revision,
      idempotencyKey: "publish-postgres-channel-freeze",
      reason: "验证同版本的男女频道公开读取",
      requestId: "request-publish-postgres-channel-freeze",
    });
    expect(published).toMatchObject({ kind: "applied", action: { state: "published" } });
    const uses = (
      await pool.query<{
        use_id: string;
        audience_code: string;
        image_slot: string;
        asset_id: string;
        status: string;
        used_at: Date | null;
      }>(
        `SELECT use_id,audience_code,image_slot,asset_id,status,used_at
        FROM daily_outfit_uses WHERE content_version=$1 ORDER BY audience_code,image_slot`,
        [submitted.result.contentVersion],
      )
    ).rows;
    expect(uses).toHaveLength(6);
    expect(uses.every((use) => use.status === "published" && use.used_at !== null)).toBe(true);
    expect([...new Set(uses.map((use) => use.audience_code))].sort()).toEqual(
      audiences.map((audience) => audience.code).sort(),
    );
    const receipts = (
      await pool.query<{ resource_id: string; snapshot: { servedAssetIds: string[] } }>(
        `SELECT resource_id,snapshot FROM outfit_library_events
        WHERE resource_kind='use' AND action='use_published' AND resource_id=ANY($1::text[])`,
        [uses.map((use) => use.use_id)],
      )
    ).rows;
    expect(receipts).toHaveLength(6);
    for (const audience of audiences) {
      const channelUses = uses.filter((use) => use.audience_code === audience.code);
      expect(channelUses).toHaveLength(3);
      expect(channelUses.map((use) => use.image_slot).sort()).toEqual([...slots].sort());
      for (const use of channelUses) {
        const frozenSlot = imageSet.slots.find(
          (slot) => slot.audience?.code === audience.code && slot.imageSlot === use.image_slot,
        );
        expect(frozenSlot).toBeDefined();
        if (frozenSlot === undefined) throw new Error("published channel use has no frozen slot");
        expect(use.asset_id).toBe(frozenSlot.coverAssetId);
        expect(frozenSlot.servedCoverAssetId).not.toBeNull();
        const expectedServedIds = [
          ...new Set([frozenSlot.servedCoverAssetId, ...(frozenSlot.servedDetailAssetIds ?? [])]),
        ];
        const matchingReceipts = receipts.filter((receipt) => receipt.resource_id === use.use_id);
        expect(matchingReceipts).toHaveLength(1);
        expect(matchingReceipts[0]?.snapshot.servedAssetIds).toEqual(expectedServedIds);
      }
    }
    const reader = new PostgresPublishedContentReader(pool);
    const women = await reader.findActiveByFortuneDate(fortuneDate, "women");
    const men = await reader.findActiveByFortuneDate(fortuneDate, "men");
    for (const [content, audience] of [
      [women, audiences[0]],
      [men, audiences[1]],
    ] as const) {
      expect(content?.looks).toHaveLength(3);
      expect(content?.looks.every((look) => look.audience.code === audience.code)).toBe(true);
      expect(
        content?.looks.every((look) =>
          imageSet.slots.some(
            (slot) =>
              slot.audience?.code === audience.code &&
              slot.servedCoverAssetId === look.coverImage.assetId,
          ),
        ),
      ).toBe(true);
      expect(content?.versions.contentVersion).toBe(submitted.result.contentVersion);
      expect(content?.fortuneDate).toBe(fortuneDate);
    }
    expect(men?.tiers).toEqual(women?.tiers);
    expect(
      new Set(
        [...(women?.looks ?? []), ...(men?.looks ?? [])].map((look) => look.coverImage.assetId),
      ).size,
    ).toBe(6);

    const deliveryFacts = async (contentVersion = submitted.result.contentVersion) =>
      (
        await pool.query<{
          use_id: string;
          audience_code: string;
          image_slot: string;
          status: string;
          value: unknown;
          receipts: { snapshot: { servedAssetIds: string[] } }[];
        }>(
          `SELECT usage.use_id,usage.audience_code,usage.image_slot,usage.status,to_jsonb(usage) AS value,
          COALESCE((SELECT jsonb_agg(to_jsonb(event) ORDER BY event.resource_revision,event.event_id)
            FROM outfit_library_events event WHERE event.resource_kind='use'
            AND event.action='use_published' AND event.resource_id=usage.use_id),'[]'::jsonb) AS receipts
          FROM daily_outfit_uses usage WHERE usage.content_version=$1
          ORDER BY usage.audience_code,usage.image_slot,usage.use_id`,
          [contentVersion],
        )
      ).rows;
    const beforeDelivery = await deliveryFacts();
    const malePrimary = imageSet.slots.find(
      (slot) => slot.audience?.code === "adult_men" && slot.imageSlot === "required_primary",
    )!;
    const imageService = new DailyImageAssetService(store, new LocalBinaryImageAssetStore(), {
      now: () => new Date(now),
    });
    const beforeWithdrawal = await store.readVersionView(submitted.result.contentVersion);
    const imageWithdrawal = await imageService.withdrawVersionAsset({
      actorId: "operator-channel-freeze",
      assetId: malePrimary.coverAssetId,
      contentVersion: submitted.result.contentVersion,
      expectedActiveContentVersion: submitted.result.contentVersion,
      expectedLifecycleRevision: beforeWithdrawal!.projection.revision,
      idempotencyKey: "withdraw-male-primary-channel-freeze",
      reason: "隔离验证男频道图片停用与同频道降级",
      requestId: "request-withdraw-male-primary-channel-freeze",
    });
    expect(imageWithdrawal).toMatchObject({
      kind: "withdrawn",
      result: { deliveryAction: "fallback_activated" },
    });
    if (imageWithdrawal.kind !== "withdrawn") throw new Error("male channel withdrawal failed");
    const afterImageSet = imageWithdrawal.result.dailyImageSet;
    const afterDelivery = await deliveryFacts();
    expect(afterDelivery).toHaveLength(6);
    for (const before of beforeDelivery) {
      const after = afterDelivery.find((use) => use.use_id === before.use_id)!;
      if (before.audience_code !== "adult_men" || before.image_slot !== "required_primary") {
        expect(after).toEqual(before);
        continue;
      }
      const slot = afterImageSet.slots.find(
        (candidate) =>
          candidate.audience?.code === "adult_men" && candidate.imageSlot === "required_primary",
      )!;
      expect(after.status).toBe("published");
      expect(slot.deliveryStatus).toBe("fallback");
      expect(slot.servedCoverAssetId).toBe(malePrimary.fallbackAssetId);
      expect(slot.servedCoverAssetId).not.toBe(malePrimary.coverAssetId);
      expect(after.receipts).toHaveLength(before.receipts.length + 1);
      expect(after.receipts.slice(0, before.receipts.length)).toEqual(before.receipts);
      const servedAssetIds = [...new Set([slot.servedCoverAssetId, ...slot.servedDetailAssetIds])];
      expect(after.receipts.at(-1)?.snapshot.servedAssetIds).toEqual(servedAssetIds);
      const maleAssetIds = imageSet.slots
        .filter((candidate) => candidate.audience?.code === "adult_men")
        .flatMap((candidate) => [candidate.coverAssetId, ...candidate.detailAssetIds]);
      expect(servedAssetIds.every((assetId) => maleAssetIds.includes(assetId!))).toBe(true);
    }
    expect((await reader.findActiveByFortuneDate(fortuneDate, "women"))?.looks).toEqual(
      women?.looks,
    );
    const menAfterWithdrawal = await reader.findActiveByFortuneDate(fortuneDate, "men");
    expect(menAfterWithdrawal?.looks).toHaveLength(3);
    expect(menAfterWithdrawal?.looks.every((look) => look.audience.code === "adult_men")).toBe(
      true,
    );

    const lifecycle = new ContentLifecycleService(store, { now: () => new Date(now) });
    const evidence = await lifecycle.addMasterReviewEvidence({
      actorId: "operator-channel-freeze",
      contentVersion: submitted.result.contentVersion,
      evidence: {
        conclusion: "confirmed",
        notes: "隔离测试：恢复前固定答案核对凭证。",
        references: [{ kind: "note", reference: "channel-freeze-test-master-evidence" }],
        reviewedAt: now,
        reviewerDisplayName: "集成测试核对者",
      },
      expectedLifecycleRevision: imageWithdrawal.result.lifecycleRevision,
      idempotencyKey: "evidence-channel-freeze-restore",
      requestId: "request-evidence-channel-freeze-restore",
    });
    expect(evidence.kind).toBe("added");
    const replacement = await freeze(store, fixture("postgres-channel-replacement", true));
    const replacementPublished = await release.publish({
      actorId: "operator-channel-freeze",
      contentVersion: replacement.submitted.result.contentVersion,
      expectedActiveContentVersion: submitted.result.contentVersion,
      expectedLifecycleRevision: replacement.view.projection.revision,
      idempotencyKey: "publish-channel-freeze-replacement",
      reason: "隔离验证新版本替换后恢复原男女频道",
      requestId: "request-publish-channel-freeze-replacement",
    });
    expect(replacementPublished.kind).toBe("applied");
    if (replacementPublished.kind !== "applied") throw new Error("replacement publish failed");
    expect((await deliveryFacts()).every((use) => use.status === "released")).toBe(true);
    // The withdrawn primary was also another required slot's fallback. Continued
    // delivery is valid, but this version no longer satisfies safe restoration.
    const unsafeRestoration = await release.withdraw({
      actorId: "operator-channel-freeze",
      contentVersion: replacement.submitted.result.contentVersion,
      replacementContentVersion: submitted.result.contentVersion,
      expectedActiveContentVersion: replacement.submitted.result.contentVersion,
      expectedLifecycleRevision: replacementPublished.action.lifecycleRevision,
      idempotencyKey: "refuse-channel-freeze-unsafe-restore",
      reason: "不能恢复已经失去必备备用图的版本",
      requestId: "request-refuse-channel-freeze-unsafe-restore",
    });
    expect(unsafeRestoration, JSON.stringify(unsafeRestoration)).toMatchObject({
      kind: "preflight_failed",
      preflightChecks: expect.arrayContaining([
        expect.objectContaining({ code: "required_images", status: "failed" }),
      ]),
    });
    const safeVersion = replacement.submitted.result.contentVersion;
    expect(await deliveryFacts(safeVersion)).toHaveLength(6);
    const safeBefore = await deliveryFacts(safeVersion);
    const safeWomen = await reader.findActiveByFortuneDate(fortuneDate, "women");
    const safeMen = await reader.findActiveByFortuneDate(fortuneDate, "men");
    const safeEvidence = await lifecycle.addMasterReviewEvidence({
      actorId: "operator-channel-freeze",
      contentVersion: safeVersion,
      evidence: {
        conclusion: "confirmed",
        notes: "隔离测试：未停用图片的安全版本核对凭证。",
        references: [{ kind: "note", reference: "channel-freeze-safe-restore-evidence" }],
        reviewedAt: now,
        reviewerDisplayName: "集成测试核对者",
      },
      expectedLifecycleRevision: replacementPublished.action.lifecycleRevision,
      idempotencyKey: "evidence-channel-freeze-safe-restore",
      requestId: "request-evidence-channel-freeze-safe-restore",
    });
    expect(safeEvidence.kind, JSON.stringify(safeEvidence)).toBe("added");
    const newest = await freeze(store, fixture("postgres-channel-newest"));
    const newestPublished = await release.publish({
      actorId: "operator-channel-freeze",
      contentVersion: newest.submitted.result.contentVersion,
      expectedActiveContentVersion: safeVersion,
      expectedLifecycleRevision: newest.view.projection.revision,
      idempotencyKey: "publish-channel-freeze-newest",
      reason: "隔离验证下线当前版后恢复未停图的安全旧版",
      requestId: "request-publish-channel-freeze-newest",
    });
    expect(newestPublished.kind, JSON.stringify(newestPublished)).toBe("applied");
    if (newestPublished.kind !== "applied") throw new Error("newest publish failed");
    expect((await deliveryFacts(safeVersion)).every((use) => use.status === "released")).toBe(true);
    const restored = await release.withdraw({
      actorId: "operator-channel-freeze",
      contentVersion: newest.submitted.result.contentVersion,
      replacementContentVersion: safeVersion,
      expectedActiveContentVersion: newest.submitted.result.contentVersion,
      expectedLifecycleRevision: newestPublished.action.lifecycleRevision,
      idempotencyKey: "withdraw-channel-freeze-and-restore",
      reason: "下线新版本并恢复未停图的安全旧版本",
      requestId: "request-withdraw-channel-freeze-and-restore",
    });
    expect(restored, JSON.stringify(restored)).toMatchObject({
      kind: "applied",
      action: { activeContentVersion: safeVersion, state: "withdrawn" },
    });
    const restoredUses = await deliveryFacts(safeVersion);
    const currentUses = restoredUses.filter((use) => use.status === "published");
    expect(restoredUses).toHaveLength(12);
    expect(currentUses).toHaveLength(6);
    expect(
      restoredUses.filter((use) => safeBefore.some((before) => before.use_id === use.use_id)),
    ).toHaveLength(6);
    expect(
      restoredUses
        .filter((use) => safeBefore.some((before) => before.use_id === use.use_id))
        .every((use) => use.status === "released"),
    ).toBe(true);
    for (const audience of audiences) {
      const channelUses = currentUses.filter((use) => use.audience_code === audience.code);
      expect(channelUses).toHaveLength(3);
      expect(channelUses.map((use) => use.image_slot).sort()).toEqual([...slots].sort());
      for (const use of channelUses) {
        expect(safeBefore.some((before) => before.use_id === use.use_id)).toBe(false);
        const slot = replacement.imageSet.slots.find(
          (candidate) =>
            candidate.audience?.code === audience.code && candidate.imageSlot === use.image_slot,
        )!;
        expect(use.receipts).toHaveLength(1);
        expect(use.receipts[0]?.snapshot.servedAssetIds).toEqual([
          ...new Set([slot.servedCoverAssetId, ...slot.servedDetailAssetIds]),
        ]);
      }
    }
    const replacementUses = (
      await pool.query<{ status: string }>(
        "SELECT status FROM daily_outfit_uses WHERE content_version=$1",
        [newest.submitted.result.contentVersion],
      )
    ).rows;
    expect(replacementUses).toHaveLength(6);
    expect(replacementUses.every((use) => use.status === "released")).toBe(true);
    expect((await reader.findActiveByFortuneDate(fortuneDate, "women"))?.looks).toEqual(
      safeWomen?.looks,
    );
    expect((await reader.findActiveByFortuneDate(fortuneDate, "men"))?.looks).toEqual(
      safeMen?.looks,
    );
  });

  it("checks plan readiness against the matching channel visual and selection identity", async () => {
    const examples = JSON.parse(
      await readFile(resolve(process.cwd(), "../../docs/api/examples/outfit-library.json"), "utf8"),
    ) as Record<string, { example: { value: unknown } }>;
    const template = examples.templateCreate?.example.value;
    const plan = examples.plan?.example.value;
    if (
      !isOutfitSchema("CreateOutfitTemplateRequest", template) ||
      !isOutfitSchema("OutfitPlan", plan)
    )
      throw new Error("invalid readiness contract fixtures");
    template.definition.audience = audiences[1];
    plan.definition.audience = audiences[1];
    const templateId = "channel-readiness-template";
    const templateVersion = "channel-readiness-template-version";
    const planVersion = "channel-readiness-plan";
    await pool.query(
      `INSERT INTO outfit_templates(template_id,revision,working_definition,created_at,updated_at)
      VALUES($1,1,$2::jsonb,$3,$3)`,
      [templateId, JSON.stringify(template.definition), now],
    );
    await pool.query(
      `INSERT INTO outfit_template_versions(template_version,template_id,family_id,definition,created_at)
      VALUES($1,$2,$3,$4::jsonb,$5)`,
      [
        templateVersion,
        templateId,
        template.definition.familyId,
        JSON.stringify(template.definition),
        now,
      ],
    );
    await pool.query(
      `INSERT INTO outfit_plans(plan_version,template_version,signature,definition,created_at)
      VALUES($1,$2,$3,$4::jsonb,$5)`,
      [
        planVersion,
        templateVersion,
        outfitPlanSignature(plan.definition),
        JSON.stringify(plan.definition),
        now,
      ],
    );
    const store = new PostgresContentLifecycleStore(pool);
    const data = fixture("postgres-channel-readiness", true);
    data.modules = prepareImmediatePublicationModules(data.modules, data.candidates)!;
    await seed(store, data);
    const selected = data.candidates.find(
      (candidate) =>
        candidate.audience?.code === "adult_men" && candidate.imageSlot === "required_primary",
    )!;
    await pool.query(
      `INSERT INTO daily_outfit_uses(use_id,revision,fortune_date,draft_id,audience_code,image_slot,
      plan_version,asset_id,origin,status,reason,created_at,updated_at)
      VALUES('channel-readiness-use',1,$1,$2,'adult_men','required_primary',$3,$4,
      'generated','reserved','隔离验证频道方案就绪判断',$5,$5)`,
      [fortuneDate, data.draftId, planVersion, selected.asset.assetId, now],
    );
    const unready = () =>
      store.transaction((transaction) => transaction.hasUnreadyOutfitSelection(data.draftId));
    await expect(unready()).resolves.toBe(false);

    const setModules = async (modules: typeof data.modules) =>
      store.transaction(async (transaction) => {
        const current = await transaction.findDraftForUpdate(data.draftId);
        if (current === null) throw new Error("readiness draft disappeared");
        await transaction.updateDraft({
          ...current,
          draft: { ...current.draft, modules, draftRevision: current.draft.draftRevision + 1 },
        });
      });
    const wrongChannel = structuredClone(data.modules);
    const women = wrongChannel.audience_channels!.find(
      (channel) => channel.audience.code === "adult_women",
    )!;
    const men = wrongChannel.audience_channels!.find(
      (channel) => channel.audience.code === "adult_men",
    )!;
    women.visual_and_rights.looks.find(
      (look) => look.imageSlot === "required_primary",
    )!.coverAssetId = selected.asset.assetId;
    men.visual_and_rights.looks.find(
      (look) => look.imageSlot === "required_primary",
    )!.coverAssetId = men.visual_and_rights.looks.find(
      (look) => look.imageSlot === "optional",
    )!.coverAssetId;
    await setModules(wrongChannel);
    await expect(unready()).resolves.toBe(true);
    await setModules(data.modules);
    await expect(unready()).resolves.toBe(false);

    await pool.query(
      `UPDATE draft_image_slot_selections SET audience_code='legacy'
      WHERE draft_id=$1 AND audience_code='adult_men' AND image_slot='required_primary'`,
      [data.draftId],
    );
    await expect(unready()).resolves.toBe(true);

    const legacy = fixture("postgres-legacy-readiness", true);
    delete legacy.modules.audience_channels;
    legacy.candidates = legacy.candidates
      .filter((candidate) => candidate.audience?.code === "adult_women")
      .map((candidate) => {
        const original = { ...candidate };
        delete original.audience;
        return original;
      });
    legacy.modules = prepareImmediatePublicationModules(legacy.modules, legacy.candidates)!;
    await seed(store, legacy);
    await pool.query(
      `INSERT INTO daily_outfit_uses(use_id,revision,fortune_date,draft_id,image_slot,plan_version,
      asset_id,origin,status,reason,created_at,updated_at)
      VALUES('legacy-readiness-use',1,$1,$2,'required_primary',$3,$4,'generated','reserved',
      '隔离验证旧版顶层穿搭就绪判断',$5,$5)`,
      [fortuneDate, legacy.draftId, planVersion, legacy.candidates[0]!.asset.assetId, now],
    );
    await expect(
      store.transaction((transaction) => transaction.hasUnreadyOutfitSelection(legacy.draftId)),
    ).resolves.toBe(false);
  });

  it("refuses to roll back outfit audiences while preserving recorded channel history", async () => {
    const store = new PostgresContentLifecycleStore(pool);
    const data = fixture("postgres-channel-rollback");
    const { submitted } = await freeze(store, data);
    const snapshot = async () =>
      (
        await pool.query(
          `SELECT use_id,audience_code,image_slot,asset_id,status,content_version
          FROM daily_outfit_uses WHERE content_version=$1 ORDER BY audience_code,image_slot`,
          [submitted.result.contentVersion],
        )
      ).rows;
    const before = await snapshot();
    expect(before).toHaveLength(6);
    expect(before.every((use) => use.audience_code !== "legacy")).toBe(true);
    const migrationName = "000035_add_audience_to_daily_outfit_uses";
    const appliedMigrations = (
      await pool.query<{ name: string }>("SELECT name FROM pgmigrations ORDER BY id DESC")
    ).rows;
    const latestMigrationName = appliedMigrations[0]!.name;
    const rollbackCount =
      appliedMigrations.findIndex((migration) => migration.name === migrationName) + 1;
    expect(rollbackCount).toBeGreaterThan(0);
    const { runner } = await import("node-pg-migrate");
    await expect(
      runner({
        databaseUrl: databaseUrl!,
        dir: resolve(process.cwd(), "migrations"),
        direction: "down",
        count: rollbackCount,
        migrationsTable: "pgmigrations",
        log: () => undefined,
      }),
    ).rejects.toThrow("cannot remove outfit audience while channel history exists");
    expect(await snapshot()).toEqual(before);
    expect(
      (await pool.query("SELECT name FROM pgmigrations WHERE name=$1", [migrationName])).rows,
    ).toEqual([{ name: migrationName }]);
    // node-pg-migrate commits each migration separately. The empty correction
    // migration can roll back before 35 refuses; restore it for subsequent reads.
    await runner({
      databaseUrl: databaseUrl!,
      dir: resolve(process.cwd(), "migrations"),
      direction: "up",
      migrationsTable: "pgmigrations",
      log: () => undefined,
    });
    expect(
      (await pool.query("SELECT name FROM pgmigrations WHERE name=$1", [latestMigrationName])).rows,
    ).toEqual([{ name: latestMigrationName }]);
    expect((await store.readDailyImageSet(submitted.result.contentVersion))?.slots).toHaveLength(6);
  });
});
