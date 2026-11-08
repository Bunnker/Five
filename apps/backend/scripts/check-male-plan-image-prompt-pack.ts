import { readFileSync } from "node:fs";
import { resolve } from "node:path";

type BatchPlan = {
  dedupeKey: string;
  familyId: string;
};
type Batch = { plans: BatchPlan[] };
type PromptEntry = {
  planRef: string;
  familyId: string;
  variantIndex: number;
  ageBand: string;
  scenario: string;
  weight: string;
  primaryColor: string;
  secondaryColor: string;
  prompt: string;
};
type PromptPack = { entryCount: number; entries: PromptEntry[] };

const batch = JSON.parse(
  readFileSync(
    resolve(
      process.cwd(),
      "../../output/research/gender-lifestyle-20261026/male-plan-import-requests-20261031.json",
    ),
    "utf8",
  ),
) as Batch;
const pack = JSON.parse(
  readFileSync(
    resolve(
      process.cwd(),
      "../../output/research/gender-lifestyle-20261026/male-plan-image-prompts-20261101.json",
    ),
    "utf8",
  ),
) as PromptPack;
if (pack.entryCount !== 109 || pack.entries.length !== 109 || batch.plans.length !== 109)
  throw new Error("prompt pack and source batch must each contain 109 entries");
const source = new Map(batch.plans.map((plan) => [plan.dedupeKey, plan]));
const seen = new Set<string>();
const bad: string[] = [];
for (const entry of pack.entries) {
  if (seen.has(entry.planRef)) bad.push(`duplicate planRef ${entry.planRef}`);
  seen.add(entry.planRef);
  const parts = entry.planRef.split("|");
  const plan = source.get(entry.planRef);
  if (
    plan === undefined ||
    plan.familyId !== entry.familyId ||
    Number(parts[1]) !== entry.variantIndex ||
    parts[2] !== entry.ageBand ||
    parts[3] !== entry.scenario ||
    parts[4] !== entry.weight ||
    parts[6] !== entry.primaryColor ||
    parts[7] !== entry.secondaryColor ||
    !entry.prompt.includes(`方案家族：${entry.familyId}`)
  )
    bad.push(`binding mismatch ${entry.planRef}`);
}
for (const plan of batch.plans)
  if (!seen.has(plan.dedupeKey)) bad.push(`missing planRef ${plan.dedupeKey}`);
if (bad.length > 0) throw new Error(bad.join("; "));
console.log(
  JSON.stringify({
    mode: "read_only_exact_plan_prompt_pack_check",
    entries: pack.entries.length,
    sourcePlans: batch.plans.length,
    uniquePlanRefs: seen.size,
    status: "validated_exact_plan_alignment",
  }),
);
