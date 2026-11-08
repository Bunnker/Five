import { createHash } from "node:crypto";

import type { components } from "@five/api-contract";

import {
  inspectOutfitPlan,
  inspectOutfitTemplate,
  outfitPlanSignature,
} from "../src/outfit-library/outfit-library.rules";
import { inspectOutfitProjection } from "../src/outfit-library/outfit-plan-projection";
import { isOutfitSchema } from "../src/outfit-library/outfit-library.validation";

export type BatchTemplate = {
  readonly templateRef: string;
  readonly familyId: string;
  readonly request: { readonly definition: unknown; readonly reason?: string };
};

export type BatchPlan = {
  readonly familyId: string;
  readonly variantIndex: number;
  readonly dedupeKey: string;
  readonly templateRef: string;
  readonly request: {
    readonly definition: unknown;
    readonly templateVersion?: string;
    readonly reason?: string;
  };
};

export type MalePlanBatch = {
  readonly batchId: string;
  readonly batchSha256: string;
  readonly audience: { readonly code: string };
  readonly templateCount: number;
  readonly planCount: number;
  readonly templates: readonly BatchTemplate[];
  readonly plans: readonly BatchPlan[];
};

export type TemplateDefinition = components["schemas"]["OutfitTemplateDefinition"];
export type PlanDefinition = components["schemas"]["OutfitPlanDefinition"];

export const EXPECTED_BATCH_ID = "male-plan-parity-20261031";
export const EXPECTED_TEMPLATE_COUNT = 40;
export const EXPECTED_PLAN_COUNT = 109;

export const EXPECTED_FAMILY_COUNTS: Readonly<Record<string, number>> = {
  male_long_coat_knit: 10,
  male_sweatshirt_straight: 10,
  male_warm_knit_wide: 10,
  male_blazer_tee_straight: 5,
  male_knit_straight: 6,
  male_long_cardigan_trousers: 6,
  male_shirt_straight: 6,
  male_cardigan_inner_trousers: 5,
  male_denim_jacket_trousers: 5,
  male_workwear_jumpsuit_jacket: 5,
  male_long_tee_tapered: 5,
  male_overalls_shirt: 5,
  male_shirt_relaxed_trousers: 5,
  male_short_jacket_highwaist: 4,
  male_striped_top_plain_trousers: 5,
  male_trench_shirt_trousers: 5,
  male_vest_shirt_wide: 5,
  male_tee_straight_denim: 4,
  male_blazer_knit_trousers: 1,
  male_light_knit_wide_trousers: 1,
  male_shirt_light_formal: 1,
};

function compare(left: string, right: string): number {
  return left < right ? -1 : left > right ? 1 : 0;
}

function canonicalValue(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(canonicalValue);
  if (value === null || typeof value !== "object") return value;
  return Object.fromEntries(
    Object.entries(value)
      .sort(([left], [right]) => compare(left, right))
      .map(([key, item]) => [key, canonicalValue(item)]),
  );
}

/**
 * The hash intentionally excludes the hash field itself. This makes the
 * manifest self-describing while keeping the hash stable across formatting
 * changes to the JSON file.
 */
export function computeBatchSha256(batchText: string): string {
  const parsed = JSON.parse(batchText) as Record<string, unknown>;
  const withoutHash = { ...parsed };
  delete withoutHash.batchSha256;
  return createHash("sha256")
    .update(JSON.stringify(canonicalValue(withoutHash)))
    .digest("hex");
}

export type ValidatedMalePlanBatch = {
  readonly batch: MalePlanBatch;
  readonly templates: ReadonlyMap<string, TemplateDefinition>;
  readonly templateRefs: ReadonlySet<string>;
  readonly referencedTemplateRefs: ReadonlySet<string>;
  readonly dedupeKeys: ReadonlySet<string>;
  readonly signatures: ReadonlyMap<string, string>;
  readonly familyCounts: ReadonlyMap<string, number>;
};

export function validateMalePlanBatch(batch: MalePlanBatch): ValidatedMalePlanBatch {
  if (batch.batchId !== EXPECTED_BATCH_ID) throw new Error(`unexpected batchId: ${batch.batchId}`);
  if (!/^[a-f0-9]{64}$/u.test(batch.batchSha256))
    throw new Error("batchSha256 must be a lowercase 64-character SHA-256 digest");
  if (batch.audience.code !== "adult_men")
    throw new Error(`unexpected audience: ${batch.audience.code}`);
  if (batch.templateCount !== EXPECTED_TEMPLATE_COUNT || batch.planCount !== EXPECTED_PLAN_COUNT)
    throw new Error("batch metadata must declare 40 templates and 109 plans");
  if (
    batch.templates.length !== EXPECTED_TEMPLATE_COUNT ||
    batch.plans.length !== EXPECTED_PLAN_COUNT
  )
    throw new Error("batch must contain exactly 40 templates and 109 plans");

  const templates = new Map<string, TemplateDefinition>();
  const templateRefs = new Set<string>();
  const templateFamilies = new Set<string>();
  for (const item of batch.templates) {
    if (templateRefs.has(item.templateRef))
      throw new Error(`duplicate templateRef: ${item.templateRef}`);
    if (!isOutfitSchema("OutfitTemplateDefinition", item.request.definition))
      throw new Error(`invalid template schema: ${item.templateRef}`);
    const definition = item.request.definition as TemplateDefinition;
    if (item.familyId !== definition.familyId)
      throw new Error(`template ${item.templateRef} familyId does not match definition`);
    const problem = inspectOutfitTemplate(definition);
    if (problem !== null) throw new Error(`template ${item.templateRef}: ${problem}`);
    if (definition.audience.code !== "adult_men")
      throw new Error(`template ${item.templateRef} is not adult_men`);
    templateRefs.add(item.templateRef);
    templates.set(item.templateRef, definition);
    templateFamilies.add(definition.familyId);
  }

  const dedupeKeys = new Set<string>();
  const signatures = new Map<string, string>();
  const familyCounts = new Map<string, number>();
  const referencedTemplateRefs = new Set<string>();
  for (const item of batch.plans) {
    if (dedupeKeys.has(item.dedupeKey)) throw new Error(`duplicate dedupeKey: ${item.dedupeKey}`);
    dedupeKeys.add(item.dedupeKey);
    const template = templates.get(item.templateRef);
    if (template === undefined) throw new Error(`missing template ref: ${item.templateRef}`);
    referencedTemplateRefs.add(item.templateRef);
    if (item.familyId !== template.familyId)
      throw new Error(`plan ${item.dedupeKey} familyId does not match template family`);
    const expectedTemplateVersion = `$${item.templateRef}`;
    if (item.request.templateVersion !== expectedTemplateVersion)
      throw new Error(
        `plan ${item.dedupeKey} must use templateVersion placeholder ${expectedTemplateVersion}`,
      );
    if (!isOutfitSchema("OutfitPlanDefinition", item.request.definition))
      throw new Error(`invalid plan schema: ${item.dedupeKey}`);
    const definition = item.request.definition as PlanDefinition;
    if (definition.familyId !== item.familyId)
      throw new Error(`plan ${item.dedupeKey} familyId does not match definition`);
    const problem = inspectOutfitPlan(definition, template) ?? inspectOutfitProjection(definition);
    if (problem !== null) throw new Error(`plan ${item.dedupeKey}: ${problem}`);
    if (definition.audience.code !== "adult_men")
      throw new Error(`plan ${item.dedupeKey} is not adult_men`);
    const signature = outfitPlanSignature(definition);
    const previous = signatures.get(signature);
    if (previous !== undefined)
      throw new Error(
        `duplicate physical outfit signature: ${item.dedupeKey} conflicts with ${previous}`,
      );
    signatures.set(signature, item.dedupeKey);
    familyCounts.set(item.familyId, (familyCounts.get(item.familyId) ?? 0) + 1);
  }

  const unreferencedTemplates = [...templateRefs].filter(
    (templateRef) => !referencedTemplateRefs.has(templateRef),
  );
  if (unreferencedTemplates.length > 0)
    throw new Error(`unreferenced templateRef: ${unreferencedTemplates.join(", ")}`);
  for (const [familyId, expected] of Object.entries(EXPECTED_FAMILY_COUNTS)) {
    if (familyCounts.get(familyId) !== expected)
      throw new Error(`family ${familyId} must contain ${expected} plans`);
  }
  if (familyCounts.size !== Object.keys(EXPECTED_FAMILY_COUNTS).length)
    throw new Error("batch contains an unexpected family");
  if (templateFamilies.size !== Object.keys(EXPECTED_FAMILY_COUNTS).length)
    throw new Error("batch templates do not cover all expected families");

  return {
    batch,
    templates,
    templateRefs,
    referencedTemplateRefs,
    dedupeKeys,
    signatures,
    familyCounts,
  };
}
