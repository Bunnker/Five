import { createHash } from "node:crypto";
import { MalePlanAdminClient } from "./male-plan-admin-client";
import { readFile, writeFile } from "node:fs/promises";
import { resolve } from "node:path";

import {
  computeBatchSha256,
  validateMalePlanBatch,
  type MalePlanBatch,
} from "./male-plan-batch-validation";
import {
  completeMalePlanImport,
  property,
  reconcileMalePlanImport,
  type MalePlanImportLedger as Ledger,
} from "./male-plan-import-resume";

function required(name: string): string {
  const value = process.env[name];
  if (value === undefined || value.length === 0)
    throw new Error(`${name} is required for --execute`);
  return value;
}

function parseArgs(): { batchPath: string; ledgerPath: string; execute: boolean } {
  const args = process.argv.slice(2);
  const executeIndex = args.indexOf("--execute");
  if (executeIndex >= 0) args.splice(executeIndex, 1);
  const [batchArg, ledgerArg, ...rest] = args;
  if (rest.length > 0) {
    throw new Error(
      "Usage: import-male-plan-batch-via-admin [batch.json] [ledger.json] [--execute]",
    );
  }
  const defaultDir = resolve(process.cwd(), "../../output/research/gender-lifestyle-20261026");
  return {
    batchPath: resolve(batchArg ?? `${defaultDir}/male-plan-import-requests-20261031.json`),
    ledgerPath: resolve(ledgerArg ?? `${defaultDir}/male-plan-import-ledger-20261031.json`),
    execute: executeIndex >= 0,
  };
}

async function readJson<T>(path: string): Promise<T> {
  return JSON.parse(await readFile(path, "utf8")) as T;
}

async function loadLedger(path: string, batchId: string, batchSha256: string): Promise<Ledger> {
  try {
    const ledger = await readJson<Ledger>(path);
    if (ledger.batchId !== batchId)
      throw new Error("ledger batchId does not match the request batch");
    if (ledger.batchSha256 !== batchSha256)
      throw new Error(
        "ledger batchSha256 does not match the request batch; do not resume a changed batch",
      );
    return ledger;
  } catch (error) {
    if (error instanceof Error && "code" in error && error.code === "ENOENT") {
      return { batchId, batchSha256, templates: {}, plans: {} };
    }
    if (error instanceof SyntaxError) throw new Error("ledger is not valid JSON", { cause: error });
    throw error;
  }
}

async function saveLedger(path: string, ledger: Ledger): Promise<void> {
  await writeFile(path, `${JSON.stringify(ledger, null, 2)}\n`, { mode: 0o600 });
}

function count(batch: MalePlanBatch): { templates: number; plans: number; families: number } {
  return {
    templates: batch.templates.length,
    plans: batch.plans.length,
    families: new Set(batch.plans.map((item) => item.familyId)).size,
  };
}

async function main(): Promise<void> {
  const { batchPath, ledgerPath, execute } = parseArgs();
  const batchText = await readFile(batchPath, "utf8");
  const rawFileSha256 = createHash("sha256").update(batchText).digest("hex");
  const batch = JSON.parse(batchText) as MalePlanBatch;
  const canonicalBatchSha256 = computeBatchSha256(batchText);
  if (batch.batchSha256 !== canonicalBatchSha256)
    throw new Error(
      `batchSha256 mismatch: manifest=${batch.batchSha256 ?? "missing"}, computed=${canonicalBatchSha256}`,
    );
  // The manifest hash remains stable if JSON formatting is normalized. The
  // raw-file hash is reported for troubleshooting only.
  const validated = validateMalePlanBatch(batch);
  const batchId = batch.batchId;
  const summary = count(batch);
  if (!execute) {
    process.stdout.write(
      `${JSON.stringify({ mode: "dry_run", batchId, batchSha256: canonicalBatchSha256, rawFileSha256, signatureCount: validated.signatures.size, ...summary, next: "rerun with --execute and admin env vars" })}\n`,
    );
    return;
  }
  const baseUrlValue = required("FIVE_ADMIN_API_BASE_URL");
  const origin = required("FIVE_ADMIN_ORIGIN");
  const client = new MalePlanAdminClient(new URL(baseUrlValue), origin);
  const ledger = await loadLedger(ledgerPath, batchId, canonicalBatchSha256);
  await client.login(required("FIVE_ADMIN_USERNAME"), required("FIVE_ADMIN_PASSWORD"));
  reconcileMalePlanImport(batch.plans, validated.signatures, ledger, await client.listPlans());
  for (const [index, template] of batch.templates.entries()) {
    if (ledger.templates[template.templateRef] !== undefined) continue;
    const created = await client.createTemplate(
      template,
      `male-batch-template-${String(index + 1).padStart(2, "0")}-20261031`,
    );
    const templateId = property(created.value, "templateId");
    if (typeof templateId !== "string")
      throw new Error(`template ${template.templateRef} response has no templateId`);
    const frozen = await client.freezeTemplate(
      templateId,
      created.etag,
      `male-batch-freeze-${String(index + 1).padStart(2, "0")}-20261031`,
    );
    const selectedVersion = property(frozen.value, "selectedVersion");
    const templateVersion = property(selectedVersion, "templateVersion");
    if (typeof templateVersion !== "string")
      throw new Error(
        `template ${template.templateRef} response has no selectedVersion.templateVersion`,
      );
    ledger.templates[template.templateRef] = { templateId, templateVersion, etag: frozen.etag };
    await saveLedger(ledgerPath, ledger);
  }
  await completeMalePlanImport(batch.plans, validated.signatures, ledger, client, () =>
    saveLedger(ledgerPath, ledger),
  );
  process.stdout.write(
    `${JSON.stringify({ mode: "executed", batchId, batchSha256: canonicalBatchSha256, rawFileSha256, ...summary, ledgerPath })}\n`,
  );
}

void main().catch((error: unknown) => {
  process.stderr.write(`${error instanceof Error ? error.message : String(error)}\n`);
  process.exitCode = 1;
});
