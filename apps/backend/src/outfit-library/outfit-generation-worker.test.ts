import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it, vi } from "vitest";
import type { GeneratedImageUploader } from "../content-production/content-image-production.worker";
import type { GeneratedImage, ImageGenerator } from "../content-production/openai-image.generator";
import type {
  ClaimedDayCorrectionImageJob,
  DayCorrectionImageJobStore,
} from "../day-correction/day-correction-image-job.store";
import { DayCorrectionImageWorker } from "../day-correction/day-correction-image.worker";
import { StructuredDailyContentGenerator } from "../content-production/structured-daily-content.generator";
import type {
  OutfitGenerationCheckpoint,
  OutfitGenerationCheckpoints,
} from "./outfit-generation-checkpoint";
import { OUTFIT_PLAN_PROMPT_VERSION } from "./outfit-image-prompt";
import { isOutfitSchema } from "./outfit-library.validation";

function setup() {
  const fixtures = JSON.parse(
    readFileSync(resolve(process.cwd(), "../../docs/api/examples/outfit-library.json"), "utf8"),
  ) as Record<string, { example: { value: unknown } }>;
  const plan = fixtures.plan?.example.value;
  if (!isOutfitSchema("OutfitPlan", plan)) throw new Error("Invalid generation plan fixture");
  const job: ClaimedDayCorrectionImageJob = {
    actorId: "operator",
    attempts: 1,
    attemptLimit: 3,
    availableAt: "2026-09-08T00:00:00Z",
    completedAssetId: null,
    correctionId: "correction",
    draftId: "draft",
    draftRevision: 3,
    fortuneDate: "2026-09-08",
    generationRevision: 1,
    imageSlot: "required_alternative",
    jobId: "planned-image-job",
    lastError: null,
    modules: new StructuredDailyContentGenerator().generate("2026-09-08"),
    promptVersion: OUTFIT_PLAN_PROMPT_VERSION,
    reason: "按固定方案生成",
    requestId: "planned-image-request",
    requestedAt: "2026-09-08T00:00:00Z",
    status: "claimed",
    outfitUseId: "reserved-outfit-use",
  };
  let checkpoint: OutfitGenerationCheckpoint | null = null;
  const checkpoints: OutfitGenerationCheckpoints = {
    plan: vi.fn(async () => plan),
    begin: vi.fn<OutfitGenerationCheckpoints["begin"]>(async () => {
      if (checkpoint === null) {
        checkpoint = { kind: "unknown" };
        return { kind: "generate" };
      }
      return checkpoint;
    }),
    save: vi.fn(async (input) => {
      checkpoint = { kind: "ready", image: input.image, generatedAt: input.generatedAt };
    }),
    stored: vi.fn(async (input) => {
      checkpoint = { kind: "stored", assetId: input.assetId };
    }),
    unknown: vi.fn(async () => {
      checkpoint = { kind: "unknown" };
    }),
  };
  const recordFailure = vi.fn(
    async (input: Parameters<DayCorrectionImageJobStore["recordFailure"]>[0]) =>
      input.terminal ? ("exhausted" as const) : ("retry_scheduled" as const),
  );
  const complete = vi.fn(async () => "completed" as const);
  const store = {
    claimNext: vi.fn(async () => job),
    recordFailure,
    complete,
  } as unknown as DayCorrectionImageJobStore;
  const generated: GeneratedImage = {
    bytes: Buffer.from("test-image"),
    declaredMediaType: "image/png",
    model: "test-provider",
    reproductionReference: "test-receipt",
  };
  const generate = vi.fn<ImageGenerator["generate"]>(async () => generated);
  const generator: ImageGenerator = { generate };
  const upload = vi.fn<GeneratedImageUploader["upload"]>(async () => ({
    assetId: "generated-asset",
    draftRevision: 4,
    sha256: "a".repeat(64),
  }));
  let now = new Date("2026-09-08T01:00:00Z");
  const worker = new DayCorrectionImageWorker(
    store,
    generator,
    { upload },
    { now: () => new Date(now) },
    checkpoints,
  );
  return {
    worker,
    job,
    plan,
    checkpoints,
    generate,
    upload,
    complete,
    recordFailure,
    advance: () => {
      now = new Date("2026-09-08T01:02:00Z");
    },
  };
}

describe("fixed outfit generation worker", () => {
  it("uses the frozen garment list and saves the result before uploading", async () => {
    const t = setup();
    t.upload.mockImplementationOnce(async () => {
      expect(t.checkpoints.save).toHaveBeenCalledOnce();
      return { assetId: "generated-asset", draftRevision: 4, sha256: "a".repeat(64) };
    });
    expect(await t.worker.runOne()).toBe("generated");
    const prompt = t.generate.mock.calls[0]![0].prompt;
    expect(prompt).toContain("宽松衬衫：黑色（主色）");
    expect(prompt).toContain("高腰直筒裤：白色（辅助色）");
    expect(prompt).toContain("穿法自然垂落");
    expect(prompt).not.toContain("2026-09-08");
    expect(t.checkpoints.stored).toHaveBeenCalledWith({
      useId: t.job.outfitUseId,
      jobId: t.job.jobId,
      assetId: "generated-asset",
    });
    expect(t.upload.mock.calls[0]![0]).not.toHaveProperty("audience");
  });
  it("keeps an explicit audience job on the frozen plan prompt and tags its actual plan audience", async () => {
    const t = setup();
    Object.assign(t.job, { audience: t.plan.definition.audience });
    expect(await t.worker.runOne()).toBe("generated");
    expect(t.generate.mock.calls[0]![0].prompt).toContain("宽松衬衫：黑色（主色）");
    expect(t.generate.mock.calls[0]![0].prompt).toContain("以下是固定服装清单");
    expect(t.upload).toHaveBeenCalledWith(
      expect.objectContaining({
        audience: t.plan.definition.audience,
        promptVersion: OUTFIT_PLAN_PROMPT_VERSION,
      }),
    );
  });
  it("stops a mismatched audience before generation instead of relabeling the plan", async () => {
    const t = setup();
    Object.assign(t.job, {
      audience: {
        code: t.plan.definition.audience.code === "adult_men" ? "adult_women" : "adult_men",
        label: "错误频道",
      },
    });
    expect(await t.worker.runOne()).toBe("failed");
    expect(t.generate).not.toHaveBeenCalled();
    expect(t.upload).not.toHaveBeenCalled();
    expect(t.recordFailure).toHaveBeenCalledWith(
      expect.objectContaining({ terminal: true, error: expect.stringContaining("人群不一致") }),
    );
  });
  it("retries upload from the saved result without another generation or a changed generation time", async () => {
    const t = setup();
    t.upload.mockRejectedValueOnce(new Error("temporary upload failure"));
    expect(await t.worker.runOne()).toBe("retrying");
    t.advance();
    expect(await t.worker.runOne()).toBe("generated");
    expect(t.generate).toHaveBeenCalledOnce();
    expect(t.upload).toHaveBeenCalledTimes(2);
    expect(t.upload.mock.calls[1]![0].bytes).toEqual(t.upload.mock.calls[0]![0].bytes);
    expect(t.upload.mock.calls[1]![0].generatedAt).toBe(t.upload.mock.calls[0]![0].generatedAt);
  });
  it("recovers a completed upload without calling either the provider or uploader again", async () => {
    const t = setup();
    t.complete.mockRejectedValueOnce(new Error("completion transaction disconnected"));
    expect(await t.worker.runOne()).toBe("retrying");
    expect(await t.worker.runOne()).toBe("generated");
    expect(t.generate).toHaveBeenCalledOnce();
    expect(t.upload).toHaveBeenCalledOnce();
    expect(t.complete).toHaveBeenCalledTimes(2);
  });
  it("recovers a saved result when its database acknowledgement is lost", async () => {
    const t = setup();
    const save = vi.mocked(t.checkpoints.save);
    const persist = save.getMockImplementation()!;
    save.mockImplementationOnce(async (input) => {
      await persist(input);
      throw new Error("lost database acknowledgement");
    });
    expect(await t.worker.runOne()).toBe("retrying");
    expect(await t.worker.runOne()).toBe("generated");
    expect(t.generate).toHaveBeenCalledOnce();
    expect(t.upload).toHaveBeenCalledOnce();
    expect(t.checkpoints.unknown).not.toHaveBeenCalled();
  });
  it("halts an uncertain provider call instead of automatically spending on the same task again", async () => {
    const t = setup();
    t.generate.mockRejectedValueOnce(new Error("provider timeout"));
    expect(await t.worker.runOne()).toBe("failed");
    expect(t.checkpoints.unknown).toHaveBeenCalledOnce();
    expect(t.recordFailure).toHaveBeenCalledWith(
      expect.objectContaining({ terminal: true, error: expect.stringContaining("待核对") }),
    );
    expect(await t.worker.runOne()).toBe("failed");
    expect(t.generate).toHaveBeenCalledOnce();
    expect(t.upload).not.toHaveBeenCalled();
  });
  it("does not fall back to the generic prompt when the reservation is released or the prompt version is unknown", async () => {
    const released = setup();
    vi.mocked(released.checkpoints.plan).mockResolvedValue(null);
    expect(await released.worker.runOne()).toBe("failed");
    expect(released.generate).not.toHaveBeenCalled();
    const outdated = setup();
    Object.assign(outdated.job, { promptVersion: "unknown-plan-version" });
    expect(await outdated.worker.runOne()).toBe("failed");
    expect(outdated.generate).not.toHaveBeenCalled();
  });
});
