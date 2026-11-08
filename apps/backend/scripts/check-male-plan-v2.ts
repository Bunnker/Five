import { createHash } from "node:crypto";
import { readFile, writeFile } from "node:fs/promises";
import { isAbsolute, relative, resolve } from "node:path";
import type { components } from "@five/api-contract";
import { isOutfitSchema } from "../src/outfit-library/outfit-library.validation";
import {
  evaluateV2MonthlyStructure,
  simulateV2ProductionPlanner,
  validateMalePlanV2Draft,
  type PlanningDate,
} from "./male-plan-v2.validation";

function record(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
const hash = (bytes: string | Buffer) => createHash("sha256").update(bytes).digest("hex");

async function main() {
  const root = resolve(__dirname, "../../..");
  const folder = resolve(root, "output/research/gender-lifestyle-20261026");
  const args = process.argv.slice(2);
  if (args.includes("--help")) {
    process.stdout.write(
      "Usage: check-male-plan-v2 [draft.json] [--coverage coverage.json] [--output report.json]\nOffline only. Hypothetical image identities test plan capacity; no gallery/API/DB writes.\n",
    );
    return;
  }
  let inputPath = resolve(folder, "male-plan-v2-draft-20261107.json");
  let coveragePath = resolve(
    root,
    "output/research/daily-outfit-coverage/2026-11-07-2026-12-06-v2.json",
  );
  let outputPath = resolve(folder, "male-plan-v2-validation-20261107.json");
  for (let i = 0; i < args.length; i += 1) {
    const arg = args[i]!;
    if (arg === "--coverage" || arg === "--output") {
      const next = args[++i];
      if (!next) throw new Error(`${arg} requires a path`);
      if (arg === "--coverage") coveragePath = resolve(root, next);
      else outputPath = resolve(root, next);
    } else if (i === 0 && !arg.startsWith("--")) inputPath = resolve(root, arg);
    else throw new Error(`Unsupported argument: ${arg}`);
  }
  const [text, coverageText, oldText] = await Promise.all([
    readFile(inputPath, "utf8"),
    readFile(coveragePath, "utf8"),
    readFile(resolve(folder, "male-plan-import-requests-20261031.json"), "utf8"),
  ]);
  const draftValue: unknown = JSON.parse(text);
  const oldValue: unknown = JSON.parse(oldText);
  const originals = new Map<string, components["schemas"]["OutfitPlanDefinition"]>();
  if (!record(oldValue) || !Array.isArray(oldValue.plans))
    throw new Error("Original source batch missing plans");
  for (const item of oldValue.plans) {
    if (
      !record(item) ||
      typeof item.dedupeKey !== "string" ||
      !record(item.request) ||
      !isOutfitSchema("OutfitPlanDefinition", item.request.definition)
    )
      throw new Error("Original source plan violates its contract");
    originals.set(item.dedupeKey, item.request.definition);
  }
  const draft = validateMalePlanV2Draft(draftValue, originals);
  if (!record(draftValue) || !Array.isArray(draftValue.sourceFiles))
    throw new Error("V2 source hashes missing");
  const protectedPaths = new Set([
    inputPath,
    coveragePath,
    resolve(folder, "male-plan-import-requests-20261031.json"),
  ]);
  for (const source of draftValue.sourceFiles) {
    if (!record(source) || typeof source.path !== "string" || typeof source.sha256 !== "string")
      throw new Error("V2 source fingerprint invalid");
    const path = resolve(root, source.path);
    const fromRoot = relative(root, path);
    if (fromRoot.startsWith("..") || isAbsolute(fromRoot))
      throw new Error("V2 source must be inside this repository");
    if (hash(await readFile(path)) !== source.sha256)
      throw new Error(`V2 source changed: ${source.path}`);
    protectedPaths.add(path);
  }
  if (protectedPaths.has(outputPath))
    throw new Error("Report cannot overwrite its source evidence");
  const coverageValue: unknown = JSON.parse(coverageText);
  if (
    !record(coverageValue) ||
    !Array.isArray(coverageValue.days) ||
    coverageValue.days.length === 0
  )
    throw new Error("Coverage evidence has no dates");
  const dates: PlanningDate[] = coverageValue.days.map((day: unknown) => {
    if (
      !record(day) ||
      typeof day.fortuneDate !== "string" ||
      !/^\d{4}-\d{2}-\d{2}$/u.test(day.fortuneDate) ||
      !isOutfitSchema("ElementCode", day.colorBasisElement)
    )
      throw new Error("Invalid coverage date or color basis");
    return { fortuneDate: day.fortuneDate, colorBasisElement: day.colorBasisElement };
  });
  for (let i = 1; i < dates.length; i += 1)
    if (
      Date.parse(`${dates[i]!.fortuneDate}T00:00:00Z`) -
        Date.parse(`${dates[i - 1]!.fortuneDate}T00:00:00Z`) !==
      86_400_000
    )
      throw new Error("Coverage dates must be consecutive and sorted");
  const monthly = evaluateV2MonthlyStructure(draft);
  const simulation = simulateV2ProductionPlanner(draft, dates);
  const winterPlans = draft.plans.filter(
    (plan) =>
      plan.lineageAction !== "retained" &&
      plan.definition.weight === "warm" &&
      [11, 12, 1, 2, 3].every((month) => plan.definition.applicableMonths.includes(month)),
  );
  const winterOnlySimulation = simulateV2ProductionPlanner({ ...draft, plans: winterPlans }, dates);
  const capacityComplete =
    simulation.completeDays === dates.length && simulation.sameDayFamilyRepeats.length === 0;
  const monthlyComplete = monthly.every((row) => row.distinctTriple);
  const report = {
    schemaVersion: "male-plan-v2-validation-v1",
    batchId: draft.batchId,
    sourceDraft: { path: relative(root, inputPath), sha256: hash(text) },
    sourceCoverage: { path: relative(root, coveragePath), sha256: hash(coverageText) },
    algorithmSources: await Promise.all(
      [
        "apps/backend/scripts/male-plan-v2.validation.ts",
        "apps/backend/src/outfit-library/daily-outfit-coverage.ts",
        "apps/backend/src/outfit-library/outfit-selection.ts",
        "apps/backend/src/outfit-library/outfit-library.rules.ts",
      ].map(async (path) => ({ path, sha256: hash(await readFile(resolve(root, path))) })),
    ),
    scope:
      "111 current male plans, monthly structure and hypothetical sequential current production planner. Empty initial history; no actual images, reviews, formal import or production delivery are proven.",
    counts: {
      templates: draft.templates.size,
      plans: draft.plans.length,
      retained: draft.plans.filter((plan) => plan.lineageAction === "retained").length,
    },
    monthlyStructureComplete: monthlyComplete,
    monthly,
    simulation,
    winterNewOnly: { hypotheticalPlanCount: winterPlans.length, ...winterOnlySimulation },
    status:
      capacityComplete && monthlyComplete
        ? "plan_capacity_passed_not_delivery"
        : "plan_capacity_incomplete",
    actualDeliveryComplete: false,
  };
  await writeFile(outputPath, `${JSON.stringify(report, null, 2)}\n`);
  process.stdout.write(
    `${JSON.stringify({
      status: report.status,
      counts: report.counts,
      monthlyStructureComplete: monthlyComplete,
      simulationCompleteDays: simulation.completeDays,
      selectedSlots: simulation.selectedSlots,
      targetSlots: simulation.targetSlots,
      sameDayFamilyRepeatDays: simulation.sameDayFamilyRepeats.length,
      output: relative(root, outputPath),
      actualDeliveryComplete: false,
    })}\n`,
  );
  if (report.status === "plan_capacity_incomplete") process.exitCode = 2;
}

void main().catch((error: unknown) => {
  process.stderr.write(`${error instanceof Error ? error.message : "V2 validation failed"}\n`);
  process.exitCode = 1;
});
