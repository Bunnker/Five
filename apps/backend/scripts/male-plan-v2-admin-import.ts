import { outfitHash, outfitPlanSignature } from "../src/outfit-library/outfit-library.rules";
import { isOutfitSchema } from "../src/outfit-library/outfit-library.validation";
import type { BatchPlan, BatchTemplate } from "./male-plan-batch-validation";
import {
  completeMalePlanImport,
  property,
  reconcileMalePlanImport,
  type MalePlanImportLedger,
} from "./male-plan-import-resume";
import type { ValidatedV2Draft } from "./male-plan-v2.validation";

export type PreparedV2AdminImport = {
  batchId: string;
  batchSha256: string;
  templates: BatchTemplate[];
  plans: BatchPlan[];
  signatures: Map<string, string>;
};
export function prepareV2AdminImport(draft: ValidatedV2Draft): PreparedV2AdminImport {
  const templates = [...draft.templates].map(([templateRef, definition]) => ({
    templateRef,
    familyId: definition.familyId,
    request: {
      definition,
      reason: "按真实五行与季节容量修订当前男装目录；保留历史版本及原图证据。",
    },
  }));
  const plans = draft.plans.map((plan, index) => ({
    dedupeKey: plan.planRef,
    templateRef: plan.templateRef,
    familyId: plan.definition.familyId,
    variantIndex: index + 1,
    request: {
      definition: plan.definition,
      templateVersion: `$${plan.templateRef}`,
      reason: "男装V2当前目录方案；日期内容仍通过正常选图和新版本保存生效。",
    },
  }));
  return {
    batchId: draft.batchId,
    batchSha256: outfitHash({ batchId: draft.batchId, templates, plans }),
    templates,
    plans,
    signatures: new Map(
      draft.plans.map((plan) => [outfitPlanSignature(plan.definition), plan.planRef]),
    ),
  };
}
export function v2ImportKey(batch: PreparedV2AdminImport, operation: string, ref: string) {
  return `male-v2-${batch.batchSha256.slice(0, 16)}-${operation}-${outfitHash(ref).slice(0, 24)}`;
}
export interface V2AdminImportClient {
  createTemplate(item: BatchTemplate, key: string): Promise<{ value: unknown; etag: string }>;
  freezeTemplate(
    templateId: string,
    etag: string,
    key: string,
  ): Promise<{ value: unknown; etag: string }>;
  getTemplate(templateId: string): Promise<{ value: unknown; etag: string }>;
  listPlans(): Promise<readonly unknown[]>;
  createPlan(item: BatchPlan, templateVersion: string, key: string): Promise<unknown>;
}

async function verifyTemplate(
  batch: PreparedV2AdminImport,
  item: BatchTemplate,
  ledger: MalePlanImportLedger,
  client: V2AdminImportClient,
) {
  const entry = ledger.templates[item.templateRef];
  if (!entry) throw new Error(`Missing V2 template ledger: ${item.templateRef}`);
  const { value } = await client.getTemplate(entry.templateId);
  const selected = property(value, "selectedVersion");
  const definition = property(selected, "definition");
  if (
    property(value, "templateId") !== entry.templateId ||
    property(value, "enabled") !== true ||
    property(selected, "templateVersion") !== entry.templateVersion ||
    !isOutfitSchema("OutfitTemplateDefinition", definition) ||
    outfitHash(definition) !== outfitHash(item.request.definition)
  )
    throw new Error(
      `V2 template current version/availability/definition changed: ${batch.batchId}/${item.templateRef}`,
    );
}

/** Executes only the prepared catalogue operations. No image, date content,
 * existing template availability, or published snapshot is modified here. */
export async function executeV2AdminImport(
  batch: PreparedV2AdminImport,
  ledger: MalePlanImportLedger,
  client: V2AdminImportClient,
  save: () => Promise<void>,
) {
  if (ledger.batchId !== batch.batchId || ledger.batchSha256 !== batch.batchSha256)
    throw new Error("V2 ledger does not belong to this immutable request batch");
  reconcileMalePlanImport(batch.plans, batch.signatures, ledger, await client.listPlans());
  for (const item of batch.templates) {
    if (ledger.templates[item.templateRef] === undefined) {
      const created = await client.createTemplate(
        item,
        v2ImportKey(batch, "template", item.templateRef),
      );
      const templateId = property(created.value, "templateId");
      if (typeof templateId !== "string")
        throw new Error(`No V2 template ID for ${item.templateRef}`);
      const frozen = await client.freezeTemplate(
        templateId,
        created.etag,
        v2ImportKey(batch, "freeze", item.templateRef),
      );
      const templateVersion = property(
        property(frozen.value, "selectedVersion"),
        "templateVersion",
      );
      if (typeof templateVersion !== "string")
        throw new Error(`No V2 template version for ${item.templateRef}`);
      ledger.templates[item.templateRef] = { templateId, templateVersion, etag: frozen.etag };
      await save();
    }
    await verifyTemplate(batch, item, ledger, client);
  }
  await completeMalePlanImport(batch.plans, batch.signatures, ledger, client, save, (plan) =>
    v2ImportKey(batch, "plan", plan.dedupeKey),
  );
  for (const item of batch.templates) await verifyTemplate(batch, item, ledger, client);
}
