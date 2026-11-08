import { createHash } from "node:crypto";

type PlanDescriptor = {
  planRef: string;
  familyId: string;
  variantIndex: number;
  ageBand: string;
  scenario: string;
  weight: string;
  primaryColor: string;
  secondaryColor: string;
  promptVersion: string;
  season?: string;
  templateRef?: string;
  applicableMonths?: number[];
};
export type CandidateEntry = PlanDescriptor & {
  generationBatchId?: string;
  batchPosition?: number;
  file: string;
  sha256: string;
  mimeType: string;
  format: string;
  width: number;
  height: number;
  declaredModel: string;
  sourceType: string;
  formalGalleryImported: boolean;
  reviewStatus: string;
  rightsStatus: string;
  aiLabelStatus: string;
};
export type BatchProgress = {
  batchId: string;
  expectedPlans: number;
  completedPlans: number;
  missingPlanRefs?: string[];
};
export type CandidateManifest = {
  sourcePromptPackSha256: string;
  entryCount: number;
  expectedPlanCount: number;
  entries: CandidateEntry[];
  completedBatches?: BatchProgress[];
  batchProgress?: BatchProgress[];
};
export type PromptPack = { entryCount: number; entries: PlanDescriptor[] };
export type GenerationQueue = {
  sourcePromptPackSha256: string;
  batchCount: number;
  totalPlans: number;
  batches: { batchId: string; planCount: number; planRefs: string[] }[];
};

const descriptorKeys = [
  "familyId",
  "variantIndex",
  "ageBand",
  "scenario",
  "weight",
  "primaryColor",
  "secondaryColor",
  "promptVersion",
] as const;
const optionalDescriptorKeys = ["season", "templateRef", "applicableMonths"] as const;
const pngSignature = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);

export function validateCandidateImages(input: {
  manifest: CandidateManifest;
  promptPack: PromptPack;
  queue: GenerationQueue;
  sourcePromptPackSha256: string;
  readImage: (file: string) => Buffer;
}) {
  const { manifest, promptPack, queue, sourcePromptPackSha256, readImage } = input;
  const errors: string[] = [];
  if (manifest.sourcePromptPackSha256 !== sourcePromptPackSha256)
    errors.push("manifest sourcePromptPackSha256 mismatch");
  if (queue.sourcePromptPackSha256 !== sourcePromptPackSha256)
    errors.push("queue sourcePromptPackSha256 mismatch");
  const prompts = new Map(promptPack.entries.map((entry) => [entry.planRef, entry]));
  if (
    promptPack.entryCount !== promptPack.entries.length ||
    prompts.size !== promptPack.entries.length
  )
    errors.push("prompt pack count/unique planRef mismatch");
  if (manifest.expectedPlanCount !== prompts.size) errors.push("expectedPlanCount mismatch");
  if (manifest.entryCount !== manifest.entries.length) errors.push("entryCount mismatch");
  const queueRefs = new Set<string>();
  const queuePositions = new Map<string, { batchId: string; position: number }>();
  const queueIds = new Set<string>();
  for (const batch of queue.batches) {
    if (queueIds.has(batch.batchId)) errors.push(`duplicate queue batchId: ${batch.batchId}`);
    queueIds.add(batch.batchId);
    if (batch.planCount !== batch.planRefs.length)
      errors.push(`queue planCount mismatch: ${batch.batchId}`);
    for (const [index, ref] of batch.planRefs.entries()) {
      if (queueRefs.has(ref)) errors.push(`duplicate queue planRef: ${ref}`);
      queueRefs.add(ref);
      queuePositions.set(ref, { batchId: batch.batchId, position: index + 1 });
      if (!prompts.has(ref)) errors.push(`unknown queue planRef: ${ref}`);
    }
  }
  if (queue.batchCount !== queue.batches.length || queue.totalPlans !== queueRefs.size)
    errors.push("queue batchCount/totalPlans mismatch");
  for (const ref of prompts.keys())
    if (!queueRefs.has(ref)) errors.push(`plan missing from queue: ${ref}`);

  const seen = new Set<string>();
  const downloadedPlanRefs = new Set<string>();
  const imageOwners = new Map<string, string>();
  for (const entry of manifest.entries) {
    if (seen.has(entry.planRef)) errors.push(`duplicate planRef: ${entry.planRef}`);
    seen.add(entry.planRef);
    const prompt = prompts.get(entry.planRef);
    if (!prompt) errors.push(`unknown planRef: ${entry.planRef}`);
    else {
      for (const key of descriptorKeys)
        if (entry[key] !== prompt[key]) errors.push(`${key} mismatch: ${entry.planRef}`);
      for (const key of optionalDescriptorKeys)
        if (entry[key] !== undefined && JSON.stringify(entry[key]) !== JSON.stringify(prompt[key]))
          errors.push(`${key} mismatch: ${entry.planRef}`);
    }
    if (!queueRefs.has(entry.planRef))
      errors.push(`candidate missing from queue: ${entry.planRef}`);
    const queuePosition = queuePositions.get(entry.planRef);
    if (entry.generationBatchId !== undefined && entry.generationBatchId !== queuePosition?.batchId)
      errors.push(`generationBatchId mismatch: ${entry.planRef}`);
    if (entry.batchPosition !== undefined && entry.batchPosition !== queuePosition?.position)
      errors.push(`batchPosition mismatch: ${entry.planRef}`);
    if (entry.declaredModel !== "ChatGPT web Pro" || entry.sourceType !== "ai_generated")
      errors.push(`wrong generation metadata: ${entry.planRef}`);
    if (
      entry.formalGalleryImported !== false ||
      entry.reviewStatus !== "pending" ||
      entry.rightsStatus !== "pending" ||
      entry.aiLabelStatus !== "pending"
    )
      errors.push(`candidate must remain pending: ${entry.planRef}`);
    if (entry.mimeType !== "image/png" || entry.format !== "PNG")
      errors.push(`wrong image metadata: ${entry.planRef}`);
    try {
      const bytes = readImage(entry.file);
      const digest = createHash("sha256").update(bytes).digest("hex");
      if (digest !== entry.sha256) errors.push(`sha mismatch: ${entry.planRef}`);
      const owner = imageOwners.get(digest);
      // Different exact plans require different pictures; copying a file cannot fill a missing plan.
      if (owner !== undefined && owner !== entry.planRef)
        errors.push(`image reused between exact plans: ${owner}; ${entry.planRef}`);
      imageOwners.set(digest, entry.planRef);
      const invalidFormat =
        bytes.length < 33 ||
        !bytes.subarray(0, 8).equals(pngSignature) ||
        bytes.readUInt32BE(8) !== 13 ||
        bytes.toString("ascii", 12, 16) !== "IHDR" ||
        !Number.isInteger(entry.width) ||
        !Number.isInteger(entry.height) ||
        entry.width <= 0 ||
        entry.height <= 0 ||
        bytes.readUInt32BE(16) !== entry.width ||
        bytes.readUInt32BE(20) !== entry.height;
      if (invalidFormat) errors.push(`image dimensions/format mismatch: ${entry.planRef}`);
      if (!invalidFormat && digest === entry.sha256) downloadedPlanRefs.add(entry.planRef);
    } catch {
      errors.push(`cannot read image: ${entry.planRef} (${entry.file})`);
    }
  }
  const batches = queue.batches.map((batch) => {
    const missingPlanRefs = batch.planRefs.filter((ref) => !downloadedPlanRefs.has(ref));
    return {
      batchId: batch.batchId,
      expectedPlans: batch.planRefs.length,
      completedPlans: batch.planRefs.length - missingPlanRefs.length,
      missingPlanRefs,
    };
  });
  for (const key of ["completedBatches", "batchProgress"] as const) {
    const declaredIds = new Set<string>();
    for (const declared of manifest[key] ?? []) {
      if (declaredIds.has(declared.batchId)) errors.push(`duplicate ${key}: ${declared.batchId}`);
      declaredIds.add(declared.batchId);
      const actual = batches.find((batch) => batch.batchId === declared.batchId);
      if (!actual) errors.push(`unknown ${key}: ${declared.batchId}`);
      else {
        if (
          declared.expectedPlans !== actual.expectedPlans ||
          declared.completedPlans !== actual.completedPlans ||
          (declared.missingPlanRefs !== undefined &&
            JSON.stringify([...declared.missingPlanRefs].sort()) !==
              JSON.stringify([...actual.missingPlanRefs].sort()))
        )
          errors.push(`${key} counts/refs mismatch: ${declared.batchId}`);
        if (key === "completedBatches" && actual.missingPlanRefs.length > 0)
          errors.push(`completedBatches contains incomplete batch: ${declared.batchId}`);
      }
    }
  }
  return {
    entries: manifest.entries.length,
    expectedPlanCount: prompts.size,
    uniquePlanRefs: seen.size,
    remainingPlanCount: [...prompts.keys()].filter((ref) => !downloadedPlanRefs.has(ref)).length,
    completedPlansMeaning:
      "downloaded_exact_plan_files_with_valid_hash_and_png_header_not_visual_approval",
    batches,
    errors,
    status:
      errors.length === 0
        ? "validated_pending_exact_plan_candidates"
        : "invalid_candidate_manifest",
  };
}
