import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { Pool } from "pg";

type PromptEntry = {
  planRef: string;
  templateVersion: string;
  familyId: string;
  prompt: string;
  ageBand: "18–35" | "35+";
  ageBandSource: string;
  primaryColor: string;
  secondaryColor: string;
  colorLabels: string[];
  generation: {
    declaredModel: string;
    formalGalleryImported: boolean;
    reviewStatus: string;
  };
};

type Pack = {
  entryCount: number;
  sourcePlanCount: number;
  missingPlanCount: number;
  entries: PromptEntry[];
};

const packPath = resolve(
  process.cwd(),
  "../../output/research/gender-lifestyle-20261026/female-gap-image-prompts-20261101.json",
);
const pack = JSON.parse(readFileSync(packPath, "utf8")) as Pack;
const planRefs = new Set<string>();
for (const entry of pack.entries) {
  if (planRefs.has(entry.planRef)) throw new Error(`duplicate planRef: ${entry.planRef}`);
  planRefs.add(entry.planRef);
  if (entry.ageBandSource !== "prompt_only_visual_split; database definition has no ageBand")
    throw new Error(`unexpected age-band source: ${entry.planRef}`);
  if (entry.generation.declaredModel !== "ChatGPT web Pro")
    throw new Error(`wrong generation model: ${entry.planRef}`);
  if (entry.generation.formalGalleryImported || entry.generation.reviewStatus !== "pending")
    throw new Error(`candidate must remain pending: ${entry.planRef}`);
  if (entry.colorLabels.some((label) => !entry.prompt.includes(label)))
    throw new Error(`prompt is missing color labels: ${entry.planRef}`);
}
if (pack.entryCount !== pack.entries.length) throw new Error("entryCount mismatch");
if (pack.missingPlanCount !== pack.entries.length) throw new Error("missingPlanCount mismatch");

async function main(): Promise<void> {
  const databaseUrl = process.env.DATABASE_URL;
  if (databaseUrl === undefined)
    throw new Error("DATABASE_URL is required for the read-only check");
  const pool = new Pool({ connectionString: databaseUrl });
  try {
    const result = await pool.query<{
      plan_version: string;
      plan_count: string;
      missing_count: string;
    }>(
      `WITH women AS (
       SELECT plan_version
       FROM outfit_plans
       WHERE definition->'audience'->>'code' = 'adult_women'
     ), missing AS (
       SELECT w.plan_version
       FROM women w
       WHERE NOT EXISTS (
         SELECT 1
         FROM outfit_image_profile_versions profile
         WHERE profile.definition->'planVersions' @> jsonb_build_array(w.plan_version)
       )
     )
     SELECT
       (SELECT count(*)::text FROM women) AS plan_count,
       (SELECT count(*)::text FROM missing) AS missing_count,
       string_agg(plan_version, ',' ORDER BY plan_version) AS plan_version
     FROM missing`,
    );
    const row = result.rows[0];
    const currentMissing = new Set((row?.plan_version ?? "").split(",").filter(Boolean));
    if (Number(row?.plan_count) !== pack.sourcePlanCount)
      throw new Error(`source plan count changed: ${row?.plan_count}`);
    if (Number(row?.missing_count) !== pack.missingPlanCount)
      throw new Error(`source missing count changed: ${row?.missing_count}`);
    if (
      currentMissing.size !== planRefs.size ||
      [...currentMissing].some((ref) => !planRefs.has(ref))
    )
      throw new Error("prompt pack does not match the current read-only missing-plan set");
    console.log(
      JSON.stringify({
        mode: "read_only_female_gap_prompt_check",
        sourcePlanCount: Number(row?.plan_count),
        missingPlanCount: Number(row?.missing_count),
        promptEntries: pack.entries.length,
        uniquePlanRefs: planRefs.size,
        status: "validated_prompt_pack_pending_chatgpt_pro_generation",
      }),
    );
  } finally {
    await pool.end();
  }
}

void main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
});
