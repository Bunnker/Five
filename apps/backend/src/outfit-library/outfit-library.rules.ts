import { createHash } from "node:crypto";

import type { components } from "@five/api-contract";
import { isAdminImageAsset } from "@five/api-contract/runtime";

import { CalendarRuleEngine, type FiveElement } from "../calendar/calendar-rule-engine";
import { FIVE_ELEMENT_PRESENTATION } from "../calendar/five-element-presentation";
import {
  resolveFiveElementTiers,
  type CalendarTierAnswer,
} from "../calendar/five-element-relations";
import type {
  OutfitEligibilityReason,
  OutfitImageProfileVersion,
  OutfitPlanDefinition,
  OutfitPlanPart,
  OutfitTemplateDefinition,
} from "./outfit-library.types";

export const INITIAL_OUTFIT_AUDIENCE = { code: "adult_women", label: "成年女性" } as const;

export function isFreshOutfitGenerationUsable(asset: unknown, withdrawn: boolean): boolean {
  return (
    isAdminImageAsset(asset) &&
    !withdrawn &&
    asset.reviewStatus !== "rejected" &&
    asset.reviewStatus !== "withdrawn" &&
    asset.rightsStatus !== "rejected" &&
    asset.rightsStatus !== "revoked" &&
    asset.aiLabelStatus !== "failed"
  );
}

const palette = new Map(
  Object.entries(FIVE_ELEMENT_PRESENTATION).flatMap(([element, presentation]) =>
    presentation.colors.map(
      (color) => [color.colorCode, { ...color, element: element as FiveElement }] as const,
    ),
  ),
);

function compare(left: string, right: string): number {
  return left < right ? -1 : left > right ? 1 : 0;
}

export function canonicalOutfitValue(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(canonicalOutfitValue);
  if (value === null || typeof value !== "object") return value;
  return Object.fromEntries(
    Object.entries(value)
      .sort(([a], [b]) => compare(a, b))
      .map(([key, item]) => [key, canonicalOutfitValue(item)]),
  );
}

export function outfitHash(value: unknown): string {
  return createHash("sha256")
    .update(JSON.stringify(canonicalOutfitValue(value)))
    .digest("hex");
}

function physicalParts(parts: readonly OutfitPlanPart[]) {
  return [...parts]
    .sort((a, b) => compare(a.partId, b.partId))
    .map((part) => ({
      ...part,
      colors: [...part.colors].sort((a, b) =>
        compare(`${a.role}:${a.colorCode}`, `${b.role}:${b.colorCode}`),
      ),
    }));
}

export function outfitPlanSignature(plan: OutfitPlanDefinition): string {
  return outfitHash({
    familyId: plan.familyId,
    formulaKind: plan.formulaKind,
    parts: physicalParts(plan.parts),
  });
}

export function inspectOutfitTemplate(definition: OutfitTemplateDefinition): string | null {
  const ids = definition.parts.map((part) => part.partId);
  if (new Set(ids).size !== ids.length) return "每件单品需要不同的标识。";
  if (!definition.parts.some((part) => part.colorRole === "primary"))
    return "请至少为一件单品指定主色位置。";
  if (!definition.parts.some((part) => ["top", "dress", "outerwear"].includes(part.category)))
    return "模板需要包含上衣、连身衣物或外套。";
  if (
    definition.parts.some(
      (part) => ["shoes", "bag", "accessory"].includes(part.category) && part.layer !== "accessory",
    )
  )
    return "鞋包和配饰请放在配饰层。";
  return null;
}

export function inspectOutfitPlan(
  plan: OutfitPlanDefinition,
  template: OutfitTemplateDefinition,
): string | null {
  if (plan.familyId !== template.familyId || !template.formulaKinds.includes(plan.formulaKind))
    return "方案的模板家族或配方类型与模板不符。";
  if (
    outfitHash(plan.scenario) !== outfitHash(template.scenario) ||
    outfitHash(plan.audience) !== outfitHash(template.audience) ||
    plan.weight !== template.weight
  )
    return "场景、人群与厚度需要沿用模板；改变这些条件请先保存新的模板版本。";
  if (plan.applicableMonths.some((month) => !template.applicableMonths.includes(month)))
    return "方案适用月份不能超出模板范围。";
  if (
    plan.parts.length !== template.parts.length ||
    new Set(plan.parts.map((part) => part.partId)).size !== plan.parts.length
  )
    return "方案需要完整保留模板的单品，且单品标识不能重复。";
  let colorRows = 0;
  for (const part of plan.parts) {
    const expected = template.parts.find((item) => item.partId === part.partId);
    if (expected === undefined) return "方案包含模板中不存在的单品。";
    const { colorRole, ...templatePart } = expected;
    const { colors, ...planPart } = part;
    if (outfitHash(templatePart) !== outfitHash(planPart))
      return "单品结构、版型与穿法需要沿用模板。";
    if (colors.some((color) => !palette.has(color.colorCode)))
      return "颜色必须来自 Five 的统一配色表。";
    if (!colors.some((color) => color.role === colorRole))
      return "单品需要保留模板指定的主辅颜色位置；纹样可以补充辅助色或点缀色。";
    colorRows += colors.length;
  }
  if (colorRows > 12) return "这套方案的颜色条目过多，请减少单品或纹样颜色。";
  const elements = new Set(
    plan.parts.flatMap((part) => part.colors.map((color) => palette.get(color.colorCode)?.element)),
  );
  const expectedFamilies = { mono: 1, dual: 2, triple: 3 }[plan.formulaKind];
  if (elements.size !== expectedFamilies) return "颜色组合与单色、双色或三色配方不符。";
  return null;
}

export function matchingOutfitParts(
  left: readonly OutfitPlanPart[],
  right: readonly OutfitPlanPart[],
): boolean {
  return outfitHash(physicalParts(left)) === outfitHash(physicalParts(right));
}

export function inspectImageClassification(
  definition: components["schemas"]["OutfitImageProfileDefinition"],
  plans: readonly OutfitPlanDefinition[],
): string | null {
  if (new Set(definition.parts.map((part) => part.partId)).size !== definition.parts.length)
    return "图片分类中的单品标识不能重复。";
  if (definition.parts.some((part) => part.colors.some((color) => !palette.has(color.colorCode))))
    return "图片颜色必须使用统一配色表中的颜色。";
  for (const plan of plans) {
    const matches =
      definition.composition === "detail"
        ? definition.parts.every((part) => {
            const source = plan.parts.find((item) => item.partId === part.partId);
            return source !== undefined && matchingOutfitParts([source], [part]);
          })
        : matchingOutfitParts(plan.parts, definition.parts);
    if (!matches) return "图片中记录的单品、颜色位置或穿法与关联方案不一致。";
    if (
      plan.scenario.code !== definition.scenario.code ||
      plan.weight !== definition.weight ||
      !plan.applicableMonths.some((month) => definition.applicableMonths.includes(month))
    )
      return "图片场景、厚度或适用月份与关联方案不一致。";
  }
  return null;
}

export function imageReuseReasons(
  asset: unknown,
  profile: OutfitImageProfileVersion | null,
  withdrawn: boolean,
): OutfitEligibilityReason[] {
  const reasons: OutfitEligibilityReason[] = [];
  if (withdrawn) reasons.push("asset_withdrawn");
  if (profile === null || !profile.confirmed || profile.definition.planVersions.length === 0)
    reasons.push("classification_pending");
  if (profile !== null && !profile.reuseEnabled) reasons.push("reuse_disabled");
  if (!isAdminImageAsset(asset)) return [...reasons, "asset_unavailable"];
  // Pending checks remain truthful follow-up records; only observed failures
  // prevent new use under the operator's save-and-display policy (Issue #59).
  if (asset.reviewStatus === "rejected" || asset.reviewStatus === "withdrawn")
    reasons.push("review_incomplete");
  if (asset.rightsStatus === "rejected" || asset.rightsStatus === "revoked")
    reasons.push("rights_incomplete");
  if (asset.aiLabelStatus === "failed") reasons.push("ai_label_incomplete");
  return [...new Set(reasons)];
}

export function planDateReasons(
  plan: OutfitPlanDefinition,
  fortuneDate: string,
  slot: components["schemas"]["DailyImageSlot"],
  colorBasisElement?: FiveElement,
): OutfitEligibilityReason[] {
  const reasons: OutfitEligibilityReason[] = [];
  if (!plan.applicableMonths.includes(Number(fortuneDate.slice(5, 7))))
    reasons.push("month_mismatch");
  const answer = new CalendarRuleEngine().evaluate(fortuneDate);
  if (
    !colorAssignmentMatches(
      plan.parts,
      colorBasisElement === undefined ? answer.tiers : resolveFiveElementTiers(colorBasisElement),
      slot,
    )
  )
    reasons.push("color_mismatch");
  return reasons;
}

function inspectColors(parts: readonly OutfitPlanPart[], tiers: readonly CalendarTierAnswer[]) {
  const tierByElement = new Map(tiers.map((tier) => [tier.element, tier.tierCode]));
  const usedTiers = new Set<string>();
  let invalid = false;
  let primaryMismatch = false;
  for (const part of parts)
    for (const color of part.colors) {
      const element = palette.get(color.colorCode)?.element;
      const tier = element === undefined ? undefined : tierByElement.get(element);
      if (tier === undefined || tier === "bu_li" || tier === "jiao_cha") invalid = true;
      else usedTiers.add(tier);
      if (color.role === "primary" && tier !== "da_ji") primaryMismatch = true;
    }
  return { usedTiers, invalid, primaryMismatch };
}

function colorAssignmentMatches(
  parts: readonly OutfitPlanPart[],
  tiers: readonly CalendarTierAnswer[],
  slot: components["schemas"]["DailyImageSlot"],
): boolean {
  const { usedTiers, invalid, primaryMismatch } = inspectColors(parts, tiers);
  return (
    !invalid &&
    !primaryMismatch &&
    usedTiers.has("da_ji") &&
    (slot !== "required_alternative" || !usedTiers.has("ping"))
  );
}

/** Catalogue visibility is distinct from final date/plan selection. A color-only
 * search may include detail images; a cover-purpose search uses the same color
 * assignment checks as date selection and also requires full-body composition. */
export function imageMatchesElementFilters(
  profile: OutfitImageProfileVersion | null,
  dayElement?: FiveElement,
  imageSlot?: components["schemas"]["DailyImageSlot"],
): boolean {
  if (dayElement === undefined && imageSlot === undefined) return true;
  if (profile === null) return false;
  const { parts, composition } = profile.definition;
  if (
    imageSlot !== undefined &&
    (composition !== "full_body" ||
      !parts.some((part) => part.colors.some((color) => color.role === "primary")))
  )
    return false;
  const elements =
    dayElement === undefined
      ? (Object.keys(FIVE_ELEMENT_PRESENTATION) as FiveElement[])
      : [dayElement];
  return elements.some((element) => {
    const tiers = resolveFiveElementTiers(element);
    if (imageSlot !== undefined) return colorAssignmentMatches(parts, tiers, imageSlot);
    const { invalid, usedTiers } = inspectColors(parts, tiers);
    return !invalid && usedTiers.size > 0;
  });
}

export function reviewedOutfitColor(code: string) {
  return palette.get(code) ?? null;
}
