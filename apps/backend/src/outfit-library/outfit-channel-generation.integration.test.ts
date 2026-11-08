import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import type { components } from "@five/api-contract";
import { Pool } from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { prepareImmediatePublicationModules } from "../content-lifecycle/immediate-publication-modules";
import { PostgresContentLifecycleStore } from "../content-lifecycle/postgres-content-lifecycle.store";
import { DeterministicDraftGenerator } from "../content-production/deterministic-draft.generator";
import type { StoredDraftImageAsset } from "../daily-images/daily-image-asset.store";
import type { ClaimedDayCorrectionImageJob } from "../day-correction/day-correction-image-job.store";
import { PostgresDayCorrectionImageJobStore } from "../day-correction/postgres-day-correction-image-job.store";
import { buildOutfitPlanImagePrompt } from "./outfit-image-prompt";
import { OutfitLibraryService } from "./outfit-library.service";
import { OutfitLibraryCursor } from "./outfit-library.tokens";
import type { LibraryResult, LibraryWriteContext, OutfitPlan } from "./outfit-library.types";
import { isOutfitSchema } from "./outfit-library.validation";
import { PostgresOutfitGenerationCheckpoints } from "./postgres-outfit-generation-checkpoints";
import { PostgresOutfitLibraryStore } from "./postgres-outfit-library.store";

const databaseUrl = process.env.FIVE_CHANNEL_FREEZE_TEST_DATABASE_URL;
const describeDatabase = databaseUrl === undefined ? describe.skip : describe;
const now = "2026-09-08T06:00:00.000Z";
const women = { code: "adult_women", label: "成年女性" } as const;
const men = { code: "adult_men", label: "成年男性" } as const;
const audiences = [women, men] as const;
const selectedSlot = "required_alternative";
const slots = ["required_primary", selectedSlot, "optional"] as const;
const workerId = "channel-generation-test-worker";
type Audience = (typeof audiences)[number];
type Asset = components["schemas"]["AdminImageAsset"];
type Target = { correctionId: string; draftId: string; date: string };
type Claimed = { job: ClaimedDayCorrectionImageJob; attemptToken: string };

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
function asset(id: string, bytes: Buffer = Buffer.from(id)): Asset {
  return {
    assetId: id,
    sha256: createHash("sha256").update(bytes).digest("hex"),
    altText: "本地隔离数据库合成候选，没有真实图像或供应商调用",
    fileUrl: null,
    width: 1200,
    height: 1600,
    mediaType: "image/png",
    sourceType: "ai_generated",
    generationMethod: "external_tool",
    declaredModel: "fixture-no-provider",
    generatedAt: now,
    promptVersion: "fixture-only",
    reproductionReference: `synthetic-${id}`,
    sourceMaterialReferences: [`synthetic-${id}`],
    rightsRecordIds: [`rights-${id}`],
    reviewStatus: "pending",
    rightsStatus: "pending",
    aiLabelStatus: "pending",
    manualReview: null,
  };
}

describeDatabase("outfit channel generation through real PostgreSQL", () => {
  let pool: Pool;
  let lifecycle: PostgresContentLifecycleStore;
  let library: OutfitLibraryService;
  let jobs: PostgresDayCorrectionImageJobStore;
  let checkpoints: PostgresOutfitGenerationCheckpoints;
  let sequence = 0;
  const plans = new Map<Audience["code"], OutfitPlan>();
  function context(name: string, ifMatch?: string): LibraryWriteContext {
    const key = `channel-generation-${name}-${++sequence}`;
    return {
      actorId: "channel-generation-test",
      requestId: key,
      idempotencyKey: key,
      occurredAt: now,
      ...(ifMatch === undefined ? {} : { ifMatch }),
    };
  }
  async function createPlan(audience: Audience) {
    const request = fixture("templateCreate");
    if (!isOutfitSchema("CreateOutfitTemplateRequest", request))
      throw new Error("Invalid template fixture");
    request.definition.audience = audience;
    request.definition.name = `${audience.label}固定衬衫长裤`;
    request.definition.familyId = `generation_${audience.code}`;
    request.definition.parts[0]!.itemName = `${audience.label}衬衫`;
    const template = ok(
      await library.createTemplate(request, context(`template-${audience.code}`)),
    );
    const frozen = ok(
      await library.freezeTemplate(
        template.value.templateId,
        fixture("templateFreeze"),
        context(`freeze-${audience.code}`, template.etag!),
      ),
    );
    if (frozen.value.selectedVersion === null) throw new Error("Missing template version");
    const create = fixture("planCreate");
    if (!isOutfitSchema("CreateOutfitPlanRequest", create)) throw new Error("Invalid plan fixture");
    create.templateVersion = frozen.value.selectedVersion.templateVersion;
    create.definition.audience = audience;
    create.definition.familyId = request.definition.familyId;
    create.definition.name = request.definition.name;
    create.definition.parts[0]!.itemName = request.definition.parts[0]!.itemName;
    plans.set(
      audience.code,
      ok(await library.createPlan(create, context(`plan-${audience.code}`))).value,
    );
  }
  async function seed(date: string, prefix: string): Promise<Target> {
    const draftId = `draft-generation-${prefix}`;
    const sourceId = `source-generation-${prefix}`;
    const correctionId = `correction-generation-${prefix}`;
    const candidates = audiences.flatMap((audience) =>
      slots.map((imageSlot): StoredDraftImageAsset => {
        const image = asset(`${prefix}-${audience.code}-${imageSlot}`);
        return {
          audience,
          asset: image,
          draftId,
          fortuneDate: date,
          imageSlot,
          reviewLocked: false,
          selectedForSlot: true,
          selectionSource: "manual_selection",
          storageKey: `${image.sha256.slice(0, 2)}/${image.sha256}.png`,
          uploadedAt: now,
        };
      }),
    );
    const modules = prepareImmediatePublicationModules(
      new DeterministicDraftGenerator().generate(date, audiences),
      candidates,
    );
    if (modules === null) throw new Error("Cannot prepare generation fixture");
    await lifecycle.transaction(async (transaction) => {
      for (const id of [sourceId, draftId])
        await transaction.insertDraft({
          draft: {
            draftId: id,
            fortuneDate: date,
            draftRevision: 1,
            modules,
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
          actorId: "channel-generation-test",
          draftId,
          imageSlot: candidate.imageSlot!,
          assetId: candidate.asset.assetId,
          selectionSource: "manual_selection",
          reason: "合成初始频道选图",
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
      `INSERT INTO day_corrections(correction_id,fortune_date,draft_id,source_draft_id,baseline_lifecycle_revision,correction_revision,status,created_at,updated_at)
      VALUES($1,$2,$3,$4,0,1,'open',$5,$5)`,
      [correctionId, date, draftId, sourceId, now],
    );
    return { correctionId, draftId, date };
  }
  async function queue(target: Target, audience: Audience) {
    const revision = (
      await pool.query<{ correction_revision: string; draft_revision: string }>(
        "SELECT correction_revision,draft_revision FROM day_corrections JOIN content_drafts USING(draft_id) WHERE correction_id=$1",
        [target.correctionId],
      )
    ).rows[0]!;
    return ok(
      await library.selectDayOutfit(
        target.correctionId,
        selectedSlot,
        {
          audience,
          planVersion: plans.get(audience.code)!.planVersion,
          assetId: null,
          allowRecentReuse: true,
          reason: "隔离验证频道固定方案生成",
        },
        {
          correctionRevision: Number(revision.correction_revision),
          draftRevision: Number(revision.draft_revision),
        },
        context(`queue-${audience.code}`),
      ),
    ).value;
  }
  async function claim(): Promise<Claimed> {
    const attemptToken = `channel-generation-claim-${++sequence}`;
    const job = await jobs.claimNext({
      attemptToken,
      claimedAt: now,
      leaseExpiresAt: "2026-09-08T06:10:00.000Z",
      workerId,
    });
    expect(job).not.toBeNull();
    if (job === null) throw new Error("Expected queued channel generation");
    return { job, attemptToken };
  }
  async function prepare(claimed: Claimed, prefix: string, candidateAudience?: Audience) {
    const job = claimed.job;
    const useId = job.outfitUseId!;
    const plan = await checkpoints.plan(useId);
    if (plan === null) throw new Error("Missing reserved generation plan");
    const prompt = buildOutfitPlanImagePrompt({
      plan,
      fortuneDate: job.fortuneDate,
      imageSlot: job.imageSlot,
    });
    expect(await checkpoints.begin({ useId, jobId: job.jobId, prompt, startedAt: now })).toEqual({
      kind: "generate",
    });
    expect(
      (await pool.query("SELECT state FROM outfit_generation_checkpoints WHERE use_id=$1", [useId]))
        .rows,
    ).toEqual([{ state: "started" }]);
    const bytes = Buffer.from(`synthetic-result-${prefix}-${job.audience!.code}`);
    await checkpoints.save({
      useId,
      jobId: job.jobId,
      prompt,
      image: {
        bytes,
        declaredMediaType: "image/png",
        model: "fixture-no-provider",
        reproductionReference: `synthetic-result-${prefix}`,
      },
      generatedAt: now,
    });
    expect(
      (
        await pool.query(
          "SELECT state,image_bytes FROM outfit_generation_checkpoints WHERE use_id=$1",
          [useId],
        )
      ).rows,
    ).toEqual([{ state: "ready", image_bytes: bytes }]);
    const image = asset(`result-${prefix}-${job.audience!.code}`, bytes);
    await lifecycle.transaction((transaction) =>
      transaction.insertDraftImageAsset({
        audience: candidateAudience ?? job.audience,
        asset: image,
        draftId: job.draftId,
        fortuneDate: job.fortuneDate,
        imageSlot: job.imageSlot,
        reviewLocked: false,
        selectedForSlot: false,
        selectionSource: null,
        storageKey: `${image.sha256.slice(0, 2)}/${image.sha256}.png`,
        uploadedAt: now,
      }),
    );
    return image;
  }
  async function stored(claimed: Claimed, image: Asset) {
    await checkpoints.stored({
      useId: claimed.job.outfitUseId!,
      jobId: claimed.job.jobId,
      assetId: image.assetId,
    });
    expect(
      (
        await pool.query(
          "SELECT state,asset_id,image_bytes FROM outfit_generation_checkpoints WHERE use_id=$1",
          [claimed.job.outfitUseId],
        )
      ).rows,
    ).toEqual([{ state: "stored", asset_id: image.assetId, image_bytes: null }]);
  }
  function complete(claimed: Claimed, image: Asset) {
    return jobs.complete({
      assetId: image.assetId,
      attemptToken: claimed.attemptToken,
      completedAt: now,
      jobId: claimed.job.jobId,
      workerId,
    });
  }
  async function selections(target: Target) {
    return (
      await pool.query<{ audience_code: string; asset_id: string; selection_revision: string }>(
        "SELECT audience_code,asset_id,selection_revision FROM draft_image_slot_selections WHERE draft_id=$1 AND image_slot=$2 ORDER BY audience_code",
        [target.draftId, selectedSlot],
      )
    ).rows;
  }

  beforeAll(async () => {
    const target = new URL(databaseUrl!);
    if (!target.pathname.includes("test") || !["localhost", "127.0.0.1"].includes(target.hostname))
      throw new Error("Channel generation requires an isolated local test database");
    const { runner } = await import("node-pg-migrate");
    await runner({
      databaseUrl: databaseUrl!,
      dir: resolve(process.cwd(), "migrations"),
      direction: "up",
      migrationsTable: "pgmigrations",
      log: () => undefined,
    });
    pool = new Pool({ connectionString: databaseUrl, max: 3 });
    lifecycle = new PostgresContentLifecycleStore(pool);
    jobs = new PostgresDayCorrectionImageJobStore(pool);
    checkpoints = new PostgresOutfitGenerationCheckpoints(pool);
    library = new OutfitLibraryService(
      new PostgresOutfitLibraryStore(
        pool,
        new OutfitLibraryCursor((payload) =>
          createHash("sha256").update(`test-only:${payload}`).digest(),
        ),
        () => true,
      ),
    );
    for (const audience of audiences) await createPlan(audience);
  });
  afterAll(async () => pool?.end());

  it("claims and completes both channels through durable checkpoints without replacing the other channel", async () => {
    const target = await seed("2026-09-08", "complete");
    const queued = [
      { audience: women, selection: await queue(target, women) },
      { audience: men, selection: await queue(target, men) },
    ];
    const claimed = [await claim(), await claim()];
    expect(claimed.map(({ job }) => job.audience?.code).sort()).toEqual(
      audiences.map((audience) => audience.code).sort(),
    );
    for (const entry of queued) {
      const current = await jobs.getCurrent(target.correctionId, selectedSlot, entry.audience);
      expect(current?.job).toMatchObject({
        audience: entry.audience,
        jobId: entry.selection.generationJobId,
      });
      expect(
        claimed.find(({ job }) => job.audience?.code === entry.audience.code)?.job.outfitUseId,
      ).toBe(entry.selection.use.useId);
    }
    expect((await jobs.getCurrent(target.correctionId, selectedSlot))?.job).toBeNull();
    const male = claimed.find(({ job }) => job.audience?.code === men.code)!;
    const female = claimed.find(({ job }) => job.audience?.code === women.code)!;
    expect(
      await checkpoints.begin({
        useId: male.job.outfitUseId!,
        jobId: female.job.jobId,
        prompt: "wrong-channel-test",
        startedAt: now,
      }),
    ).toEqual({ kind: "stale" });
    const results = new Map<string, Asset>();
    for (const entry of [female, male]) {
      const before = await selections(target);
      const image = await prepare(entry, "complete");
      await stored(entry, image);
      expect(await complete(entry, image)).toBe("completed");
      expect(await complete(entry, image)).toBe("stale");
      results.set(entry.job.audience!.code, image);
      const after = await selections(target);
      const other = entry.job.audience!.code === women.code ? men.code : women.code;
      expect(after.find((row) => row.audience_code === other)).toEqual(
        before.find((row) => row.audience_code === other),
      );
      expect(after.find((row) => row.audience_code === entry.job.audience!.code)?.asset_id).toBe(
        image.assetId,
      );
    }
    const uses = (
      await pool.query(
        "SELECT use_id,audience_code,status,asset_id FROM daily_outfit_uses WHERE draft_id=$1 ORDER BY audience_code",
        [target.draftId],
      )
    ).rows;
    expect(uses).toHaveLength(2);
    for (const audience of audiences)
      expect(uses).toContainEqual(
        expect.objectContaining({
          audience_code: audience.code,
          status: "reserved",
          asset_id: results.get(audience.code)!.assetId,
        }),
      );
    const draft = await lifecycle.findDraft(target.draftId);
    expect(isOutfitSchema("DraftModules", draft?.modules)).toBe(true);
    for (const audience of audiences) {
      const channel = draft!.modules.audience_channels!.find(
        (item) => item.audience.code === audience.code,
      )!;
      expect(
        channel.visual_and_rights.looks.find((look) => look.imageSlot === selectedSlot),
      ).toMatchObject({
        audience,
        coverAssetId: results.get(audience.code)!.assetId,
        title: plans.get(audience.code)!.definition.name,
      });
    }
    expect(draft!.modules.visual_and_rights).toEqual(
      draft!.modules.audience_channels![0]!.visual_and_rights,
    );
    expect(
      (
        await pool.query(
          "SELECT count(*)::integer AS n FROM outfit_library_events WHERE action='use_image_attached' AND resource_id=ANY($1::text[])",
          [uses.map((use) => use.use_id)],
        )
      ).rows,
    ).toEqual([{ n: 2 }]);
  });

  it("ignores changes in the other channel and preserves its successful selection when a stale result arrives", async () => {
    const target = await seed("2026-09-20", "stale");
    await queue(target, women);
    await queue(target, men);
    const claimed = [await claim(), await claim()];
    const male = claimed.find(({ job }) => job.audience?.code === men.code)!;
    const female = claimed.find(({ job }) => job.audience?.code === women.code)!;
    const maleImage = await prepare(male, "stale");
    const femaleImage = await prepare(female, "stale");
    await stored(male, maleImage);
    await stored(female, femaleImage);
    const initial = await selections(target);
    const originalMale = initial.find((row) => row.audience_code === men.code)!;
    await lifecycle.transaction(async (transaction) => {
      const current = await transaction.findDraftForUpdate(target.draftId);
      if (current === null) throw new Error("Missing stale fixture");
      await transaction.selectDraftImageAssetForSlot({
        audience: men,
        actorId: "channel-generation-test",
        assetId: originalMale.asset_id,
        draftId: target.draftId,
        imageSlot: selectedSlot,
        selectionSource: "manual_selection",
        reason: "男频道人工重新确认，旧生成不能覆盖",
        requestId: "request-reselect-stale-male",
        selectedAt: now,
      });
      await transaction.updateDraft({
        ...current,
        draft: { ...current.draft, draftRevision: current.draft.draftRevision + 1 },
      });
    });
    expect(await complete(female, femaleImage)).toBe("completed");
    const beforeStale = await selections(target);
    expect(await complete(male, maleImage)).toBe("stale");
    expect(await selections(target)).toEqual(beforeStale);
    expect(beforeStale.find((row) => row.audience_code === women.code)?.asset_id).toBe(
      femaleImage.assetId,
    );
    expect(beforeStale.find((row) => row.audience_code === men.code)?.asset_id).toBe(
      originalMale.asset_id,
    );
    expect(
      (
        await pool.query(
          "SELECT audience_code,status,asset_id FROM daily_outfit_uses WHERE use_id=$1",
          [male.job.outfitUseId],
        )
      ).rows,
    ).toEqual([
      { audience_code: men.code, status: "replacement_required", asset_id: maleImage.assetId },
    ]);
  });

  it("rejects a candidate from another audience in both checkpoint storage and job completion", async () => {
    const target = await seed("2026-10-02", "wrong");
    await queue(target, men);
    const claimed = await claim();
    expect(claimed.job.audience).toEqual(men);
    const before = await selections(target);
    const wrong = await prepare(claimed, "wrong", women);
    await expect(
      checkpoints.stored({
        useId: claimed.job.outfitUseId!,
        jobId: claimed.job.jobId,
        assetId: wrong.assetId,
      }),
    ).rejects.toThrow("stored asset does not match generated result or target draft");
    await expect(complete(claimed, wrong)).rejects.toThrow(
      /day_correction_image_jobs_candidate_fk/u,
    );
    await expect(
      pool.query(
        "UPDATE day_correction_image_jobs SET audience_code='adult_women' WHERE job_id=$1",
        [claimed.job.jobId],
      ),
    ).rejects.toThrow("outfit image job binding is immutable");
    expect(await selections(target)).toEqual(before);
    expect(
      (
        await pool.query(
          "SELECT state,asset_id FROM outfit_generation_checkpoints WHERE use_id=$1",
          [claimed.job.outfitUseId],
        )
      ).rows,
    ).toEqual([{ state: "ready", asset_id: null }]);
    expect((await jobs.getCurrent(target.correctionId, selectedSlot, men))?.job).toMatchObject({
      status: "claimed",
      completedAssetId: null,
      audience: men,
    });
    expect(
      (
        await pool.query("SELECT status,asset_id FROM daily_outfit_uses WHERE use_id=$1", [
          claimed.job.outfitUseId,
        ])
      ).rows,
    ).toEqual([{ status: "reserved", asset_id: null }]);
  });

  it("refuses to remove correction job audiences while retaining all channel generation history", async () => {
    const snapshot = async () =>
      (
        await pool.query<{
          jobs: { audience_code: string }[];
          uses: unknown[];
          currents: { audience_code: string }[];
        }>(
          `SELECT
          COALESCE((SELECT jsonb_agg(to_jsonb(job) ORDER BY job.job_id)
            FROM day_correction_image_jobs job),'[]'::jsonb) AS jobs,
          COALESCE((SELECT jsonb_agg(to_jsonb(usage) ORDER BY usage.use_id)
            FROM daily_outfit_uses usage),'[]'::jsonb) AS uses,
          COALESCE((SELECT jsonb_agg(to_jsonb(current) ORDER BY current.correction_id,current.audience_code,current.image_slot)
            FROM day_correction_image_slot_currents current),'[]'::jsonb) AS currents`,
        )
      ).rows[0]!;
    const before = await snapshot();
    expect(before.jobs.some((job) => job.audience_code !== "legacy")).toBe(true);
    expect(before.currents.some((current) => current.audience_code !== "legacy")).toBe(true);
    expect(before.uses.length).toBeGreaterThan(0);
    const migrationName = "000036_add_audience_to_correction_image_jobs";
    const appliedMigrations = (
      await pool.query<{ name: string }>("SELECT name FROM pgmigrations ORDER BY id DESC")
    ).rows;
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
    ).rejects.toThrow("cannot remove correction image audience while channel history exists");
    expect(await snapshot()).toEqual(before);
    expect(
      (await pool.query("SELECT name FROM pgmigrations WHERE name=$1", [migrationName])).rows,
    ).toEqual([{ name: migrationName }]);
  });
});
