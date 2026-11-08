import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import type { components } from "@five/api-contract";
import { isAdminDailyImageSet, isAdminImageAsset } from "@five/api-contract/runtime";
import { Pool } from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { ContentLifecycleService } from "../content-lifecycle/content-lifecycle.service";
import { prepareImmediatePublicationModules } from "../content-lifecycle/immediate-publication-modules";
import { PostgresContentLifecycleStore } from "../content-lifecycle/postgres-content-lifecycle.store";
import { DeterministicDraftGenerator } from "../content-production/deterministic-draft.generator";
import type { StoredDraftImageAsset } from "../daily-images/daily-image-asset.store";
import { OutfitLibraryService } from "./outfit-library.service";
import { OutfitLibraryCursor } from "./outfit-library.tokens";
import type { LibraryResult, LibraryWriteContext, OutfitPlan } from "./outfit-library.types";
import { isOutfitSchema } from "./outfit-library.validation";
import { PostgresOutfitLibraryStore } from "./postgres-outfit-library.store";

const databaseUrl = process.env.FIVE_CHANNEL_FREEZE_TEST_DATABASE_URL;
const describeDatabase = databaseUrl === undefined ? describe.skip : describe;
const now = "2026-09-08T06:00:00.000Z";
const women = { code: "adult_women", label: "成年女性" } as const;
const men = { code: "adult_men", label: "成年男性" } as const;
const audiences = [women, men] as const;
const slots = ["required_primary", "required_alternative", "optional"] as const;
const selectedSlot = "required_alternative";
type Audience = (typeof audiences)[number];
type Asset = components["schemas"]["AdminImageAsset"];
type SelectionResult = components["schemas"]["DayOutfitSelectionResult"];

const fixtures = JSON.parse(
  readFileSync(resolve(process.cwd(), "../../docs/api/examples/outfit-library.json"), "utf8"),
) as Record<string, { example: { value: unknown } }>;
function fixture(name: string): unknown {
  return structuredClone(fixtures[name]!.example.value);
}
function ok<T>(result: LibraryResult<T>): Extract<LibraryResult<T>, { kind: "ok" }> {
  expect(result.kind, JSON.stringify(result)).toBe("ok");
  if (result.kind !== "ok") throw new Error(`Library operation failed: ${JSON.stringify(result)}`);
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

describeDatabase("outfit channel selection through PostgreSQL", () => {
  let pool: Pool;
  let library: OutfitLibraryService;
  let lifecycleStore: PostgresContentLifecycleStore;
  let contextId = 0;
  const catalog = new Map<Audience["code"], { plan: OutfitPlan; assets: Asset[] }>();
  function context(name: string, ifMatch?: string): LibraryWriteContext {
    const key = `channel-selection-${name}-${++contextId}`;
    return {
      actorId: "channel-selection-test",
      requestId: key,
      idempotencyKey: key,
      occurredAt: now,
      ...(ifMatch === undefined ? {} : { ifMatch }),
    };
  }

  async function createCatalog(audience: Audience) {
    const create = fixture("templateCreate");
    if (!isOutfitSchema("CreateOutfitTemplateRequest", create))
      throw new Error("Invalid template fixture");
    create.definition.audience = audience;
    create.definition.name = `${audience.label}衬衫与长裤`;
    create.definition.familyId = `channel_${audience.code}`;
    create.definition.parts[0]!.itemName = `${audience.label}衬衫`;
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
    planRequest.definition.name = create.definition.name;
    planRequest.definition.familyId = create.definition.familyId;
    planRequest.definition.parts[0]!.itemName = create.definition.parts[0]!.itemName;
    const plan = ok(await library.createPlan(planRequest, context(`plan-${audience.code}`))).value;
    const images = ["a", "b"].map((suffix) => asset(`catalog-${audience.code}-${suffix}`));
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
    catalog.set(audience.code, { plan, assets: images });
  }

  async function seedCorrection(
    date: string,
    prefix: string,
    channels: readonly Audience[] = audiences,
  ) {
    const draftId = `draft-channel-${prefix}`;
    const sourceId = `source-channel-${prefix}`;
    const correctionId = `correction-channel-${prefix}`;
    const modules = new DeterministicDraftGenerator().generate(date, channels);
    const candidates = channels.flatMap((audience) =>
      slots.map((imageSlot): StoredDraftImageAsset => {
        const image = asset(`${prefix}-${audience.code}-${imageSlot}`);
        return {
          audience,
          asset: image,
          draftId,
          fortuneDate: date,
          imageSlot,
          reviewLocked: true,
          selectionSource: "manual_selection",
          selectedForSlot: true,
          storageKey: `${image.sha256.slice(0, 2)}/${image.sha256}.png`,
          uploadedAt: now,
        };
      }),
    );
    const prepared = prepareImmediatePublicationModules(modules, candidates);
    if (prepared === null) throw new Error("Cannot prepare synthetic channel correction");
    expect(isOutfitSchema("DraftModules", prepared)).toBe(true);
    const source = structuredClone(prepared);
    // Cleared synthetic rights come from an explicit source draft. Reuse must
    // copy these facts rather than inventing clearance during projection.
    for (const channel of source.audience_channels!) {
      const images = catalog.get(channel.audience.code as Audience["code"])!.assets;
      channel.visual_and_rights.assets.push(...structuredClone(images));
      channel.visual_and_rights.rightsRecords.push(
        ...images.map((image) => ({
          rightsRecordId: image.rightsRecordIds[0]!,
          kind: "internal_record" as const,
          reference: `synthetic-proof-${image.assetId}`,
          recordedAt: now,
        })),
      );
    }
    const compatibility = source.audience_channels![0]!;
    source.visual_and_rights = structuredClone(compatibility.visual_and_rights);
    await lifecycleStore.transaction(async (transaction) => {
      await transaction.insertDraft({
        draft: {
          draftId: sourceId,
          fortuneDate: date,
          draftRevision: 1,
          modules: source,
          state: "draft",
          createdAt: now,
          updatedAt: now,
        },
        submittedContentVersion: null,
      });
      await transaction.insertDraft({
        draft: {
          draftId,
          fortuneDate: date,
          draftRevision: 3,
          modules: prepared,
          state: "draft",
          createdAt: now,
          updatedAt: now,
        },
        submittedContentVersion: null,
      });
      for (const candidate of candidates) {
        await transaction.insertDraftImageAsset(candidate);
        await transaction.selectDraftImageAssetForSlot({
          audience: candidate.audience,
          actorId: "channel-selection-test",
          draftId,
          imageSlot: candidate.imageSlot!,
          assetId: candidate.asset.assetId,
          selectionSource: "manual_selection",
          reason: "准备合成的频道初始素材",
          requestId: `request-${candidate.asset.assetId}`,
          selectedAt: now,
        });
      }
    });
    await pool.query(
      "INSERT INTO content_lifecycle_days(fortune_date) VALUES($1) ON CONFLICT DO NOTHING",
      [date],
    );
    await pool.query(
      "INSERT INTO day_corrections(correction_id,fortune_date,draft_id,source_draft_id,baseline_lifecycle_revision,correction_revision,status,created_at,updated_at) VALUES($1,$2,$3,$4,0,2,'open',$5,$5)",
      [correctionId, date, draftId, sourceId, now],
    );
    return { correctionId, draftId, date };
  }

  async function revision(correctionId: string) {
    const row = (
      await pool.query<{ correction_revision: string; draft_revision: string }>(
        "SELECT correction.correction_revision,draft.draft_revision FROM day_corrections correction JOIN content_drafts draft USING(draft_id) WHERE correction_id=$1",
        [correctionId],
      )
    ).rows[0]!;
    return {
      correctionRevision: Number(row.correction_revision),
      draftRevision: Number(row.draft_revision),
    };
  }
  async function select(
    target: { correctionId: string },
    audience: Audience,
    image: Asset | null,
    name: string,
  ): Promise<SelectionResult> {
    return ok(
      await library.selectDayOutfit(
        target.correctionId,
        selectedSlot,
        {
          audience,
          planVersion: catalog.get(audience.code)!.plan.planVersion,
          assetId: image?.assetId ?? null,
          allowRecentReuse: true,
          reason: `测试${name}`,
        },
        await revision(target.correctionId),
        context(name),
      ),
    ).value;
  }
  async function facts(draftId: string) {
    return (
      await pool.query(
        "SELECT (SELECT count(*) FROM daily_outfit_uses WHERE draft_id=$1)::integer AS uses,(SELECT count(*) FROM day_correction_image_jobs WHERE draft_id=$1)::integer AS jobs,(SELECT count(*) FROM draft_image_candidates WHERE draft_id=$1)::integer AS candidates,(SELECT count(*) FROM outfit_library_events WHERE snapshot->>'draftId'=$1)::integer AS events,(SELECT draft_revision FROM content_drafts WHERE draft_id=$1) AS revision",
        [draftId],
      )
    ).rows;
  }

  beforeAll(async () => {
    const target = new URL(databaseUrl!);
    if (!target.pathname.includes("test") || !["localhost", "127.0.0.1"].includes(target.hostname))
      throw new Error("Outfit channel integration requires an isolated local test database");
    const { runner } = await import("node-pg-migrate");
    await runner({
      databaseUrl: databaseUrl!,
      dir: resolve(process.cwd(), "migrations"),
      direction: "up",
      migrationsTable: "pgmigrations",
      log: () => undefined,
    });
    pool = new Pool({ connectionString: databaseUrl, max: 3 });
    lifecycleStore = new PostgresContentLifecycleStore(pool);
    library = new OutfitLibraryService(
      new PostgresOutfitLibraryStore(
        pool,
        new OutfitLibraryCursor((payload) =>
          createHash("sha256").update(`test-signing-only:${payload}`).digest(),
        ),
        () => true,
      ),
    );
    for (const audience of audiences) await createCatalog(audience);
  });
  afterAll(async () => pool?.end());

  it("reads only the requested channel, rejects missing/unknown audiences and binds cursors to the channel without writes", async () => {
    const target = await seedCorrection("2026-09-08", "read");
    const before = await facts(target.draftId);
    for (const audience of audiences) {
      const read = ok(
        await library.getSelection(target.correctionId, selectedSlot, {
          audience: audience.code,
          limit: "1",
        }),
      );
      expect(read.value.selection.audience?.code).toBe(audience.code);
      expect(read.value.selection.candidates.length).toBe(1);
      expect(
        read.value.selection.candidates.every(
          (candidate) => candidate.plan.definition.audience.code === audience.code,
        ),
      ).toBe(true);
      expect(read.value.selection.nextCursor).not.toBeNull();
      const opposite = audience.code === women.code ? men : women;
      expect(
        await library.getSelection(target.correctionId, selectedSlot, {
          audience: opposite.code,
          limit: "1",
          cursor: read.value.selection.nextCursor!,
        }),
      ).toMatchObject({ kind: "invalid_argument" });
    }
    expect(await library.getSelection(target.correctionId, selectedSlot, {})).toMatchObject({
      kind: "invalid_state",
    });
    expect(
      await library.getSelection(target.correctionId, selectedSlot, { audience: "unknown" }),
    ).toMatchObject({ kind: "invalid_argument" });
    expect(await facts(target.draftId)).toEqual(before);
    const onlyWomen = await seedCorrection("2026-09-09", "missing", [women]);
    const missingBefore = await facts(onlyWomen.draftId);
    expect(
      await library.getSelection(onlyWomen.correctionId, selectedSlot, { audience: men.code }),
    ).toMatchObject({ kind: "invalid_state" });
    const body = {
      planVersion: catalog.get(men.code)!.plan.planVersion,
      assetId: catalog.get(men.code)!.assets[0]!.assetId,
      allowRecentReuse: true,
      reason: "不得创建不存在的男装频道",
    };
    expect(
      await library.selectDayOutfit(
        onlyWomen.correctionId,
        selectedSlot,
        body,
        await revision(onlyWomen.correctionId),
        context("omitted-channel-write"),
      ),
    ).toMatchObject({ kind: "invalid_state" });
    expect(
      await library.selectDayOutfit(
        onlyWomen.correctionId,
        selectedSlot,
        { ...body, audience: men },
        await revision(onlyWomen.correctionId),
        context("missing-write"),
      ),
    ).toMatchObject({ kind: "invalid_state" });
    expect(
      await library.selectDayOutfit(
        onlyWomen.correctionId,
        selectedSlot,
        { ...body, audience: { code: "unknown", label: "未知" } },
        await revision(onlyWomen.correctionId),
        context("unknown-write"),
      ),
    ).toMatchObject({ kind: "invalid_argument" });
    expect(await facts(onlyWomen.draftId)).toEqual(missingBefore);
  });

  it("selects and replaces the same named slot independently, then freezes the actual projected library plans", async () => {
    const target = await seedCorrection("2026-10-13", "reuse");
    const female = await select(target, women, catalog.get(women.code)!.assets[0]!, "reuse-women");
    const womenAfter = (await lifecycleStore.findDraft(
      target.draftId,
    ))!.modules.audience_channels!.find((channel) => channel.audience.code === women.code)!;
    const male = await select(target, men, catalog.get(men.code)!.assets[0]!, "reuse-men");
    const replacement = await select(target, men, catalog.get(men.code)!.assets[1]!, "replace-men");
    const draft = (await lifecycleStore.findDraft(target.draftId))!;
    expect(
      draft.modules.audience_channels!.find((channel) => channel.audience.code === women.code),
    ).toEqual(womenAfter);
    for (const [audience, selected] of [
      [women, female],
      [men, replacement],
    ] as const) {
      expect(selected.use.audience?.code).toBe(audience.code);
      const channel = draft.modules.audience_channels!.find(
        (entry) => entry.audience.code === audience.code,
      )!;
      expect(
        channel.visual_and_rights.looks.find((look) => look.imageSlot === selectedSlot)
          ?.coverAssetId,
      ).toBe(selected.use.assetId);
      expect(
        channel.visual_and_rights.looks.find((look) => look.imageSlot === selectedSlot)?.title,
      ).toBe(catalog.get(audience.code)!.plan.definition.name);
    }
    const uses = (
      await pool.query(
        "SELECT use_id,audience_code,status,asset_id FROM daily_outfit_uses WHERE draft_id=$1 ORDER BY use_id",
        [target.draftId],
      )
    ).rows;
    expect(uses).toContainEqual(
      expect.objectContaining({
        use_id: female.use.useId,
        audience_code: women.code,
        status: "reserved",
        asset_id: female.use.assetId,
      }),
    );
    expect(uses).toContainEqual(
      expect.objectContaining({
        use_id: male.use.useId,
        audience_code: men.code,
        status: "released",
        asset_id: male.use.assetId,
      }),
    );
    expect(uses).toContainEqual(
      expect.objectContaining({
        use_id: replacement.use.useId,
        audience_code: men.code,
        status: "reserved",
        asset_id: replacement.use.assetId,
      }),
    );
    const selected = (
      await pool.query(
        "SELECT audience_code,asset_id FROM draft_image_slot_selections WHERE draft_id=$1 AND image_slot=$2 ORDER BY audience_code",
        [target.draftId, selectedSlot],
      )
    ).rows;
    expect(selected).toEqual([
      { audience_code: men.code, asset_id: replacement.use.assetId },
      { audience_code: women.code, asset_id: female.use.assetId },
    ]);
    expect(
      await lifecycleStore.transaction((transaction) =>
        transaction.hasUnreadyOutfitSelection(target.draftId),
      ),
    ).toBe(false);
    const lifecycle = new ContentLifecycleService(lifecycleStore, { now: () => new Date(now) });
    const frozen = await lifecycle.submitCorrectionDraft({
      actorId: "channel-selection-test",
      draftId: target.draftId,
      expectedDraftRevision: draft.draftRevision,
      idempotencyKey: "freeze-channel-library-reuse",
      requestId: "request-freeze-channel-library-reuse",
    });
    expect(frozen).toMatchObject({ kind: "submitted", result: { state: "approved" } });
    if (frozen.kind !== "submitted") throw new Error("Channel library selections did not freeze");
    const imageSet = await lifecycleStore.readDailyImageSet(frozen.result.contentVersion);
    expect(isAdminDailyImageSet(imageSet)).toBe(true);
    expect(imageSet?.slots).toHaveLength(6);
    expect(
      imageSet?.slots.find(
        (slot) => slot.audience?.code === women.code && slot.imageSlot === selectedSlot,
      )?.coverAssetId,
    ).toBe(female.use.assetId);
    expect(
      imageSet?.slots.find(
        (slot) => slot.audience?.code === men.code && slot.imageSlot === selectedSlot,
      )?.coverAssetId,
    ).toBe(replacement.use.assetId);
  });

  it("queues independent same-slot generation currents and retires only the replaced men's attempt", async () => {
    const target = await seedCorrection("2026-11-19", "generation");
    const female = await select(target, women, null, "queue-women");
    const male = await select(target, men, null, "queue-men");
    const replacement = await select(target, men, null, "replace-men-job");
    expect(female.generationJobId).not.toBeNull();
    expect(male.generationJobId).not.toBeNull();
    expect(replacement.generationJobId).not.toBe(male.generationJobId);
    const currents = (
      await pool.query(
        "SELECT audience_code,current_job_id,generation_revision FROM day_correction_image_slot_currents WHERE correction_id=$1 AND image_slot=$2 ORDER BY audience_code",
        [target.correctionId, selectedSlot],
      )
    ).rows;
    expect(currents).toEqual([
      {
        audience_code: men.code,
        current_job_id: replacement.generationJobId,
        generation_revision: "2",
      },
      {
        audience_code: women.code,
        current_job_id: female.generationJobId,
        generation_revision: "1",
      },
    ]);
    const jobs = (
      await pool.query(
        "SELECT job_id,audience_code,status FROM day_correction_image_jobs WHERE correction_id=$1",
        [target.correctionId],
      )
    ).rows;
    expect(jobs).toContainEqual({
      job_id: female.generationJobId,
      audience_code: women.code,
      status: "queued",
    });
    expect(jobs).toContainEqual({
      job_id: male.generationJobId,
      audience_code: men.code,
      status: "failed",
    });
    expect(jobs).toContainEqual({
      job_id: replacement.generationJobId,
      audience_code: men.code,
      status: "queued",
    });
    const uses = (
      await pool.query(
        "SELECT use_id,audience_code,status FROM daily_outfit_uses WHERE draft_id=$1",
        [target.draftId],
      )
    ).rows;
    expect(uses).toContainEqual({
      use_id: female.use.useId,
      audience_code: women.code,
      status: "reserved",
    });
    expect(uses).toContainEqual({
      use_id: male.use.useId,
      audience_code: men.code,
      status: "released",
    });
    expect(uses).toContainEqual({
      use_id: replacement.use.useId,
      audience_code: men.code,
      status: "reserved",
    });
    expect(
      await lifecycleStore.transaction((transaction) =>
        transaction.hasUnreadyOutfitSelection(target.draftId),
      ),
    ).toBe(true);
  });

  it("keeps the still-selected men's cover in duplicate checks while its replacement generation is pending", async () => {
    const target = await seedCorrection("2026-09-20", "pending-alias");
    const maleA = catalog.get(men.code)!.assets[0]!;
    await select(target, men, maleA, "pending-alias-male-a");
    const malePlanA = catalog.get(men.code)!.plan;
    const definitionB = structuredClone(malePlanA.definition);
    definitionB.name = "等待生成的男装藏青方案B";
    definitionB.parts[0]!.colors[0]!.colorCode = "navy";
    const malePlanB = ok(
      await library.createPlan(
        {
          templateVersion: malePlanA.templateVersion,
          definition: definitionB,
          reason: "准备与旧封面不同的替换方案",
        },
        context("pending-alias-plan-b"),
      ),
    ).value;
    const queued = ok(
      await library.selectDayOutfit(
        target.correctionId,
        selectedSlot,
        {
          audience: men,
          planVersion: malePlanB.planVersion,
          assetId: null,
          allowRecentReuse: true,
          reason: "原图继续保留，等待方案B的生成结果",
        },
        await revision(target.correctionId),
        context("pending-alias-queue-b"),
      ),
    ).value;
    expect(queued.use.assetId).toBeNull();
    expect(queued.generationJobId).not.toBeNull();
    const maleSelection = (
      await pool.query(
        "SELECT asset_id FROM draft_image_slot_selections WHERE draft_id=$1 AND audience_code=$2 AND image_slot=$3",
        [target.draftId, men.code, selectedSlot],
      )
    ).rows[0]!;
    expect(maleSelection.asset_id).toBe(maleA.assetId);
    const currentDraft = (await lifecycleStore.findDraft(target.draftId))!;
    expect(
      currentDraft.modules
        .audience_channels!.find((channel) => channel.audience.code === men.code)!
        .visual_and_rights.looks.find((look) => look.imageSlot === selectedSlot)?.coverAssetId,
    ).toBe(maleA.assetId);

    // Classify the alias through the real service. Its independent identifier
    // must not bypass byte identity while another channel still selects A.
    const alias = asset("catalog-women-alias-of-male-a");
    alias.sha256 = maleA.sha256;
    await pool.query(
      "INSERT INTO daily_image_assets(asset_id,storage_key,sha256,asset_json,uploaded_at) VALUES($1,$2,$3,$4::jsonb,$5)",
      [
        alias.assetId,
        `${alias.sha256.slice(0, 2)}/${alias.sha256}.png`,
        alias.sha256,
        JSON.stringify(alias),
        now,
      ],
    );
    const image = ok(await library.getImage(alias.assetId));
    const profile = fixture("profileSave");
    if (!isOutfitSchema("SaveOutfitImageProfileRequest", profile))
      throw new Error("Invalid alias profile fixture");
    const femalePlan = catalog.get(women.code)!.plan;
    profile.definition.planVersions = [femalePlan.planVersion];
    profile.definition.parts = structuredClone(femalePlan.definition.parts);
    profile.definition.imageGroupId = "independent-alias-group";
    const saved = ok(
      await library.saveImage(
        alias.assetId,
        profile,
        context("pending-alias-profile", image.etag!),
      ),
    );
    expect(saved.value.reuseEligibility).toEqual({ eligible: true, reasons: [] });
    const before = await facts(target.draftId);
    const femaleBefore = (
      await pool.query(
        "SELECT asset_id,selection_revision FROM draft_image_slot_selections WHERE draft_id=$1 AND audience_code=$2 AND image_slot=$3",
        [target.draftId, women.code, selectedSlot],
      )
    ).rows;
    const read = ok(
      await library.getSelection(target.correctionId, selectedSlot, {
        audience: women.code,
        limit: "50",
      }),
    );
    const candidate = read.value.selection.candidates.find(
      (entry) =>
        entry.assetId === alias.assetId && entry.plan.planVersion === femalePlan.planVersion,
    );
    expect(candidate).toMatchObject({ hardEligible: false });
    expect(candidate?.reasons).toContain("same_day_duplicate");
    const denied = await library.selectDayOutfit(
      target.correctionId,
      selectedSlot,
      {
        audience: women,
        planVersion: femalePlan.planVersion,
        assetId: alias.assetId,
        allowRecentReuse: true,
        reason: "同文件别名不能用于另一频道凑图",
      },
      await revision(target.correctionId),
      context("pending-alias-denied"),
    );
    expect(denied).toMatchObject({
      kind: "ineligible",
      reasons: expect.arrayContaining(["same_day_duplicate"]),
    });
    expect(await facts(target.draftId)).toEqual(before);
    expect(
      (
        await pool.query(
          "SELECT asset_id,selection_revision FROM draft_image_slot_selections WHERE draft_id=$1 AND audience_code=$2 AND image_slot=$3",
          [target.draftId, women.code, selectedSlot],
        )
      ).rows,
    ).toEqual(femaleBefore);
  });
});
