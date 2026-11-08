import { createHash } from "node:crypto";

import { describe, expect, it } from "vitest";

import {
  validateCandidateImages,
  type CandidateEntry,
  type CandidateManifest,
  type GenerationQueue,
  type PromptPack,
} from "./male-plan-image-candidates.validation";

function fixture() {
  const image = Buffer.alloc(34);
  Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]).copy(image);
  image.writeUInt32BE(13, 8);
  image.write("IHDR", 12);
  image.writeUInt32BE(1024, 16);
  image.writeUInt32BE(1536, 20);
  const images = new Map<string, Buffer>();
  const entries: CandidateEntry[] = Array.from({ length: 6 }, (_, index) => {
    const bytes = Buffer.from(image);
    bytes[33] = index;
    const file = `${index}.png`;
    images.set(file, bytes);
    return {
      planRef: `plan-${index}`,
      familyId: `family-${index}`,
      variantIndex: 1,
      ageBand: "35+",
      scenario: "daily",
      weight: "warm",
      primaryColor: "navy",
      secondaryColor: "ivory",
      promptVersion: "v1",
      file,
      sha256: createHash("sha256").update(bytes).digest("hex"),
      mimeType: "image/png",
      format: "PNG",
      width: 1024,
      height: 1536,
      declaredModel: "ChatGPT web Pro",
      sourceType: "ai_generated",
      formalGalleryImported: false,
      reviewStatus: "pending",
      rightsStatus: "pending",
      aiLabelStatus: "pending",
    };
  });
  const promptPack: PromptPack = { entryCount: 6, entries: structuredClone(entries) };
  const queue: GenerationQueue = {
    sourcePromptPackSha256: "source-sha",
    batchCount: 3,
    totalPlans: 6,
    batches: [0, 1, 2].map((index) => ({
      batchId: `batch-${index}`,
      planCount: 2,
      planRefs: entries.slice(index * 2, index * 2 + 2).map((entry) => entry.planRef),
    })),
  };
  const manifest: CandidateManifest = {
    sourcePromptPackSha256: "source-sha",
    entryCount: 4,
    expectedPlanCount: 6,
    entries: [entries[0]!, entries[1]!, entries[2]!, entries[4]!],
    completedBatches: [{ batchId: "batch-0", expectedPlans: 2, completedPlans: 2 }],
  };
  return {
    manifest,
    promptPack,
    queue,
    sourcePromptPackSha256: "source-sha",
    images,
    readImage: (file: string) => {
      const bytes = images.get(file);
      if (!bytes) throw new Error("missing");
      return bytes;
    },
  };
}

describe("exact-plan image candidate validation", () => {
  it("rejects a candidate claiming the wrong queue batch or position", () => {
    const input = fixture();
    input.manifest.entries[0]!.generationBatchId = "batch-0";
    input.manifest.entries[0]!.batchPosition = 1;
    expect(validateCandidateImages(input).errors).toEqual([]);
    input.manifest.entries[0]!.generationBatchId = "batch-1";
    input.manifest.entries[0]!.batchPosition = 2;
    expect(validateCandidateImages(input).errors).toEqual([
      "generationBatchId mismatch: plan-0",
      "batchPosition mismatch: plan-0",
    ]);
  });

  it("derives progress by queue identity despite holes and manifest order", () => {
    const input = fixture();
    input.manifest.entries.reverse();
    const result = validateCandidateImages(input);
    expect(result.errors).toEqual([]);
    expect(result.remainingPlanCount).toBe(2);
    expect(result.batches).toEqual([
      { batchId: "batch-0", expectedPlans: 2, completedPlans: 2, missingPlanRefs: [] },
      { batchId: "batch-1", expectedPlans: 2, completedPlans: 1, missingPlanRefs: ["plan-3"] },
      { batchId: "batch-2", expectedPlans: 2, completedPlans: 1, missingPlanRefs: ["plan-5"] },
    ]);
  });

  it("rejects fabricated completed batches even if aggregate file count is correct", () => {
    const input = fixture();
    input.manifest.completedBatches!.push({
      batchId: "batch-1",
      expectedPlans: 2,
      completedPlans: 2,
    });
    const result = validateCandidateImages(input);
    expect(result.errors).toContain("completedBatches counts/refs mismatch: batch-1");
    expect(result.errors).toContain("completedBatches contains incomplete batch: batch-1");
    expect(result.batches[1]!.completedPlans).toBe(1);
  });

  it("validates optional declared batch progress and exact missing references", () => {
    const input = fixture();
    input.manifest.batchProgress = [
      { batchId: "batch-1", expectedPlans: 2, completedPlans: 1, missingPlanRefs: ["plan-3"] },
    ];
    expect(validateCandidateImages(input).errors).toEqual([]);
    input.manifest.batchProgress[0]!.missingPlanRefs = ["plan-5"];
    expect(validateCandidateImages(input).errors).toContain(
      "batchProgress counts/refs mismatch: batch-1",
    );
  });

  it("rejects stale source hashes in either manifest or queue", () => {
    const input = fixture();
    input.sourcePromptPackSha256 = "changed-source";
    expect(validateCandidateImages(input).errors).toEqual([
      "manifest sourcePromptPackSha256 mismatch",
      "queue sourcePromptPackSha256 mismatch",
    ]);
  });

  it.each([
    "familyId",
    "variantIndex",
    "ageBand",
    "scenario",
    "weight",
    "primaryColor",
    "secondaryColor",
    "promptVersion",
  ] as const)("rejects stale %s descriptor", (key) => {
    const input = fixture();
    Object.assign(input.manifest.entries[0]!, { [key]: key === "variantIndex" ? 99 : "wrong" });
    expect(validateCandidateImages(input).errors).toContain(`${key} mismatch: plan-0`);
  });

  it("checks declared optional season metadata without requiring historical missing fields", () => {
    const input = fixture();
    input.promptPack.entries[0]!.season = "winter";
    expect(validateCandidateImages(input).errors).toEqual([]);
    input.manifest.entries[0]!.season = "summer";
    expect(validateCandidateImages(input).errors).toContain("season mismatch: plan-0");
  });

  it("rejects a copied image attached to a second exact plan", () => {
    const input = fixture();
    input.manifest.entries[1]!.file = input.manifest.entries[0]!.file;
    input.manifest.entries[1]!.sha256 = input.manifest.entries[0]!.sha256;
    expect(validateCandidateImages(input).errors).toContain(
      "image reused between exact plans: plan-0; plan-1",
    );
  });

  it("rejects queue duplicates and missing source plans", () => {
    const input = fixture();
    input.queue.batches[1]!.planRefs[1] = "plan-0";
    const errors = validateCandidateImages(input).errors;
    expect(errors).toContain("duplicate queue planRef: plan-0");
    expect(errors).toContain("plan missing from queue: plan-3");
  });

  it("retains candidate lifecycle requirements", () => {
    const input = fixture();
    input.manifest.entries[0]!.formalGalleryImported = true;
    input.manifest.entries[1]!.rightsStatus = "approved";
    expect(validateCandidateImages(input).errors).toEqual([
      "candidate must remain pending: plan-0",
      "candidate must remain pending: plan-1",
    ]);
  });

  it("rejects absent images, tampered checksums and truncated PNG without crashing", () => {
    const input = fixture();
    input.images.delete("0.png");
    input.manifest.entries[1]!.sha256 = "wrong";
    input.images.set("2.png", Buffer.from("short"));
    const errors = validateCandidateImages(input).errors;
    expect(errors).toContain("cannot read image: plan-0 (0.png)");
    expect(errors).toContain("sha mismatch: plan-1");
    expect(errors).toContain("image dimensions/format mismatch: plan-2");
  });

  it("rejects false expected counts and duplicate candidate identities", () => {
    const input = fixture();
    input.manifest.expectedPlanCount = 4;
    input.manifest.entries[1] = { ...input.manifest.entries[0]! };
    const errors = validateCandidateImages(input).errors;
    expect(errors).toContain("expectedPlanCount mismatch");
    expect(errors).toContain("duplicate planRef: plan-0");
    expect(validateCandidateImages(input).uniquePlanRefs).toBe(3);
  });
});
