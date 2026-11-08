import { readFile } from "node:fs/promises";
import { resolve } from "node:path";

import { Pool } from "pg";

import {
  computeBatchSha256,
  validateMalePlanBatch,
  type MalePlanBatch,
} from "./male-plan-batch-validation";

type ExistingPlan = {
  readonly plan_version: string;
  readonly signature: string;
  readonly audience_code: string | null;
};

async function main(): Promise<void> {
  const batchPath =
    process.argv[2] ??
    resolve(
      process.cwd(),
      "../../output/research/gender-lifestyle-20261026/male-plan-import-requests-20261031.json",
    );
  const databaseUrl = process.env.DATABASE_URL;
  if (databaseUrl === undefined || databaseUrl.length === 0)
    throw new Error("DATABASE_URL is required for the read-only preflight");
  const batchText = await readFile(batchPath, "utf8");
  const batch = JSON.parse(batchText) as MalePlanBatch;
  const computedBatchSha256 = computeBatchSha256(batchText);
  if (batch.batchSha256 !== computedBatchSha256)
    throw new Error(
      `batchSha256 mismatch: manifest=${batch.batchSha256 ?? "missing"}, computed=${computedBatchSha256}`,
    );
  const validated = validateMalePlanBatch(batch);
  const signatures = new Set(validated.signatures.keys());
  const pool = new Pool({ connectionString: databaseUrl, max: 1 });
  try {
    const result = await pool.query<ExistingPlan>(
      `SELECT plan_version, signature, definition -> 'audience' ->> 'code' AS audience_code
       FROM outfit_plans`,
    );
    const adultMen = result.rows.filter((row) => row.audience_code === "adult_men");
    const conflicts = result.rows.filter((row) => signatures.has(row.signature));
    process.stdout.write(
      `${JSON.stringify({
        mode: "read_only_db_preflight",
        batchId: batch.batchId,
        batchSha256: computedBatchSha256,
        batchPlans: batch.plans.length,
        batchUniqueSignatures: signatures.size,
        currentPlans: result.rows.length,
        currentAdultMenPlans: adultMen.length,
        projectedAdultMenPlans: adultMen.length + batch.plans.length,
        conflictingExistingSignatures: conflicts.map((row) => row.plan_version),
        status:
          conflicts.length === 0 ? "safe_to_submit_for_admin_review" : "conflict_requires_review",
      })}\n`,
    );
  } finally {
    await pool.end();
  }
}

void main().catch((error: unknown) => {
  process.stderr.write(`${error instanceof Error ? error.message : String(error)}\n`);
  process.exitCode = 1;
});
