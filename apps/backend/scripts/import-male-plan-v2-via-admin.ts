import { createHash, randomUUID } from "node:crypto";
import { readFile, rename, writeFile } from "node:fs/promises";
import { relative, resolve } from "node:path";
import type { components } from "@five/api-contract";
import { isOutfitSchema } from "../src/outfit-library/outfit-library.validation";
import { MalePlanAdminClient } from "./male-plan-admin-client";
import { executeV2AdminImport, prepareV2AdminImport } from "./male-plan-v2-admin-import";
import { property, type MalePlanImportLedger } from "./male-plan-import-resume";
import { validateMalePlanV2Draft } from "./male-plan-v2.validation";

const digest = (bytes: string | Buffer) => createHash("sha256").update(bytes).digest("hex");
function required(name: string) {
  const value = process.env[name];
  if (!value) throw new Error(`${name} is required for --execute`);
  return value;
}
async function main() {
  const root = resolve(__dirname, "../../..");
  const folder = resolve(root, "output/research/gender-lifestyle-20261026");
  const args = process.argv.slice(2);
  const execute = args.includes("--execute");
  const positional = args.filter((arg) => arg !== "--execute");
  if (positional.includes("--help")) {
    process.stdout.write(
      "Usage: male-plan:v2:import [draft.json] [ledger.json] [--execute]\nDefault dry-run is offline. Execute uses the existing administrator API session login with FIVE_ADMIN_* env vars. No images/date content/old template availability are changed.\n",
    );
    return;
  }
  if (positional.length > 2 || positional.some((arg) => arg.startsWith("--")))
    throw new Error("Unsupported V2 import arguments");
  const inputPath = resolve(root, positional[0] ?? `${folder}/male-plan-v2-draft-20261107.json`);
  const ledgerPath = resolve(
    root,
    positional[1] ?? `${folder}/male-plan-v2-import-ledger-20261107.json`,
  );
  const [text, originalText, reportText] = await Promise.all([
    readFile(inputPath, "utf8"),
    readFile(resolve(folder, "male-plan-import-requests-20261031.json"), "utf8"),
    readFile(resolve(folder, "male-plan-v2-validation-20261107.json"), "utf8"),
  ]);
  const raw: unknown = JSON.parse(text);
  const source: unknown = JSON.parse(originalText);
  const originals = new Map<string, components["schemas"]["OutfitPlanDefinition"]>();
  const sourcePlans = property(source, "plans");
  if (!Array.isArray(sourcePlans)) throw new Error("Missing original V2 lineage source");
  for (const item of sourcePlans) {
    const ref = property(item, "dedupeKey");
    const definition = property(property(item, "request"), "definition");
    if (typeof ref !== "string" || !isOutfitSchema("OutfitPlanDefinition", definition))
      throw new Error("Invalid original plan source");
    originals.set(ref, definition);
  }
  const prepared = prepareV2AdminImport(validateMalePlanV2Draft(raw, originals));
  const report: unknown = JSON.parse(reportText);
  if (
    property(report, "status") !== "plan_capacity_passed_not_delivery" ||
    property(property(report, "sourceDraft"), "sha256") !== digest(text)
  )
    throw new Error("Run male-plan:v2:check against this exact draft before import");
  const fingerprints = [property(raw, "sourceFiles"), property(report, "algorithmSources")];
  for (const group of fingerprints) {
    if (!Array.isArray(group)) throw new Error("Source/algorithm fingerprints missing");
    for (const item of group) {
      const path = property(item, "path");
      const sha256 = property(item, "sha256");
      if (typeof path !== "string" || typeof sha256 !== "string")
        throw new Error("Invalid import source fingerprint");
      const absolute = resolve(root, path);
      if (relative(root, absolute).startsWith(".."))
        throw new Error("Import source must remain inside repository");
      if (digest(await readFile(absolute)) !== sha256)
        throw new Error(`Import source changed: ${path}`);
    }
  }
  const summary = {
    batchId: prepared.batchId,
    batchSha256: prepared.batchSha256,
    sourceDraftSha256: digest(text),
    templates: prepared.templates.length,
    plans: prepared.plans.length,
    uniqueSignatures: prepared.signatures.size,
    oldVersionsOrDatesModified: false,
    imagesImported: false,
  };
  if (!execute) {
    process.stdout.write(
      `${JSON.stringify({ mode: "dry_run_offline", ...summary, formalGalleryImported: false })}\n`,
    );
    return;
  }
  if (
    ledgerPath === inputPath ||
    ledgerPath === resolve(folder, "male-plan-import-requests-20261031.json")
  )
    throw new Error("Ledger cannot overwrite source evidence");
  let ledger: MalePlanImportLedger;
  try {
    ledger = JSON.parse(await readFile(ledgerPath, "utf8")) as MalePlanImportLedger;
  } catch (error) {
    if (!(error instanceof Error && "code" in error && error.code === "ENOENT")) throw error;
    ledger = {
      batchId: prepared.batchId,
      batchSha256: prepared.batchSha256,
      templates: {},
      plans: {},
    };
  }
  if (
    ledger.batchId !== prepared.batchId ||
    ledger.batchSha256 !== prepared.batchSha256 ||
    typeof ledger.templates !== "object" ||
    ledger.templates === null ||
    Array.isArray(ledger.templates) ||
    typeof ledger.plans !== "object" ||
    ledger.plans === null ||
    Array.isArray(ledger.plans)
  )
    throw new Error("Existing V2 ledger is invalid or belongs to a different request batch");
  const client = new MalePlanAdminClient(
    new URL(required("FIVE_ADMIN_API_BASE_URL")),
    required("FIVE_ADMIN_ORIGIN"),
  );
  await client.login(required("FIVE_ADMIN_USERNAME"), required("FIVE_ADMIN_PASSWORD"));
  await executeV2AdminImport(prepared, ledger, client, async () => {
    const temporary = `${ledgerPath}.${randomUUID()}.tmp`;
    await writeFile(temporary, `${JSON.stringify(ledger, null, 2)}\n`, { mode: 0o600 });
    await rename(temporary, ledgerPath);
  });
  process.stdout.write(
    `${JSON.stringify({
      mode: "executed_admin_api_and_read_back",
      ...summary,
      importedPlanMappings: Object.keys(ledger.plans).length,
      ledgerPath,
      dailyRecommendationsDelivered: false,
    })}\n`,
  );
}
void main().catch((error: unknown) => {
  process.stderr.write(`${error instanceof Error ? error.message : "V2 import failed"}\n`);
  process.exitCode = 1;
});
