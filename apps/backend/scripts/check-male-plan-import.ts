import { readFile } from "node:fs/promises";
import { resolve } from "node:path";

import {
  computeBatchSha256,
  validateMalePlanBatch,
  type MalePlanBatch,
} from "./male-plan-batch-validation";

async function main(): Promise<void> {
  const path =
    process.argv[2] ??
    resolve(
      process.cwd(),
      "../../output/research/gender-lifestyle-20261026/male-plan-import-requests-20261031.json",
    );
  const batchText = await readFile(path, "utf8");
  const batch = JSON.parse(batchText) as MalePlanBatch;
  const computedBatchSha256 = computeBatchSha256(batchText);
  if (batch.batchSha256 !== computedBatchSha256)
    throw new Error(
      `batchSha256 mismatch: manifest=${batch.batchSha256 ?? "missing"}, computed=${computedBatchSha256}`,
    );
  const validated = validateMalePlanBatch(batch);
  process.stdout.write(
    JSON.stringify({
      batchId: batch.batchId,
      batchSha256: computedBatchSha256,
      templateCount: validated.templates.size,
      planCount: batch.plans.length,
      dedupeKeyCount: validated.dedupeKeys.size,
      signatureCount: validated.signatures.size,
      familyCount: validated.familyCounts.size,
      referencedTemplateCount: validated.referencedTemplateRefs.size,
      status: "validated_draft_only",
    }) + "\n",
  );
}

void main().catch((error: unknown) => {
  process.stderr.write(`${error instanceof Error ? error.message : String(error)}\n`);
  process.exitCode = 1;
});
