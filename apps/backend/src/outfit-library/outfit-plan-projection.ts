import type { components } from "@five/api-contract";
import { createHash } from "node:crypto";

import { CalendarRuleEngine } from "../calendar/calendar-rule-engine";
import { resolveFiveElementTiers, type FiveElement } from "../calendar/five-element-relations";
import { reviewedOutfitColor, planDateReasons } from "./outfit-library.rules";
import type { OutfitPlanDefinition } from "./outfit-library.types";
import { isOutfitSchema } from "./outfit-library.validation";

type Formula = components["schemas"]["OutfitFormula"];
type Look = components["schemas"]["LookDraft"];
type Modules = components["schemas"]["DraftModules"];
type Slot = components["schemas"]["DailyImageSlot"];

const CATEGORY_LABELS: Record<components["schemas"]["OutfitGarmentCategory"], string> = {
  top: "上衣",
  bottom: "下装",
  dress: "连身衣物",
  outerwear: "外套",
  shoes: "鞋",
  bag: "包",
  accessory: "配饰",
};
const SLOT_ORDER: Record<Slot, number> = {
  required_primary: 1,
  required_alternative: 2,
  optional: 3,
};

function scopedIdentifier(base: string, scope: string | undefined): string {
  if (scope === undefined) return base;
  const readable = `${base}-${scope}`;
  return readable.length <= 80 && isOutfitSchema("OpaqueId", readable)
    ? readable
    : `outfit-${createHash("sha256")
        .update(JSON.stringify([base, scope]))
        .digest("hex")}`;
}

export function outfitPlanItems(plan: OutfitPlanDefinition): Look["items"] {
  return plan.parts.flatMap((part) =>
    part.colors.map((color, index) => {
      const colorName = reviewedOutfitColor(color.colorCode)?.name ?? color.colorCode;
      return {
        category: part.category,
        categoryLabel: `${CATEGORY_LABELS[part.category]}${part.colors.length > 1 ? `·颜色${index + 1}` : ""}`,
        colorCode: color.colorCode,
        description: `${part.itemName}${part.colors.length > 1 ? `的${colorName}部分` : ""}：${part.silhouette}、${part.material}、${part.length}；${part.wearingMethod}`,
      };
    }),
  );
}

export function inspectOutfitProjection(plan: OutfitPlanDefinition): string | null {
  if (outfitPlanItems(plan).some((item) => !isOutfitSchema("GarmentItem", item)))
    return "单品名称、版型、材质、长短与穿法合并后超过展示上限，请缩短对应说明；不会自动截断。";
  if (Array.from(`${plan.purpose}。${plan.tip}`).length > 300)
    return "穿搭目的与要点合计超过 300 字，请缩短后保存。";
  return null;
}

/** Concrete garments retain all observed colors; formula slots summarize color
 * families using the existing daily tier semantics. No image or AI recomputes
 * those colors, and no internal plan/template identifier enters public data. */
export function projectOutfitFormula(
  plan: OutfitPlanDefinition,
  fortuneDate: string,
  formulaId: string,
  lookId: string,
  colorBasisElement?: FiveElement,
): Formula {
  const tiers =
    colorBasisElement === undefined
      ? new CalendarRuleEngine().evaluate(fortuneDate).tiers
      : resolveFiveElementTiers(colorBasisElement);
  const used = new Map<string, { colors: Set<string>; garments: Set<string> }>();
  for (const part of plan.parts)
    for (const color of part.colors) {
      const element = reviewedOutfitColor(color.colorCode)?.element;
      const tier = tiers.find((item) => item.element === element)?.tierCode;
      if (tier === undefined) throw new Error("Unknown plan color");
      const group = used.get(tier) ?? { colors: new Set<string>(), garments: new Set<string>() };
      group.colors.add(color.colorCode);
      group.garments.add(CATEGORY_LABELS[part.category]);
      used.set(tier, group);
    }
  const roleLabels = ["主色", "辅助色", "点缀色"] as const;
  const roles = ["primary", "secondary", "accent"] as const;
  const slots = tiers
    .filter((tier) => used.has(tier.tierCode))
    .map((tier, index) => {
      const group = used.get(tier.tierCode)!;
      return {
        role: roles[index]!,
        roleLabel: roleLabels[index]!,
        tierCode: tier.tierCode,
        colorCodes: [...group.colors],
        garmentParts: [...group.garments],
        ratioPercent: null,
      };
    });
  return {
    formulaId,
    kind: plan.formulaKind,
    title: plan.name,
    audience: structuredClone(plan.audience),
    scenario: structuredClone(plan.scenario),
    slots,
    lookIds: [lookId],
    disclaimer: `${plan.purpose}。${plan.tip}`,
  };
}

export function projectSelectedOutfit(input: {
  identityScope?: string;
  modules: Modules;
  plan: OutfitPlanDefinition;
  fortuneDate: string;
  imageSlot: Slot;
  asset: components["schemas"]["AdminImageAsset"];
  fallbackAssetId: string | null;
}): { kind: "ready"; modules: Modules } | { kind: "invalid"; message: string } {
  const problem = inspectOutfitProjection(input.plan);
  if (problem !== null) return { kind: "invalid", message: problem };
  const colorBasisElement = input.modules.calendar_algorithm?.colorBasis?.element;
  if (planDateReasons(input.plan, input.fortuneDate, input.imageSlot, colorBasisElement).length > 0)
    return { kind: "invalid", message: "方案配色或月份不适合目标日期。" };
  const modules = structuredClone(input.modules);
  const copy = modules.copy_and_formula;
  if (copy === null || modules.calendar_algorithm === null)
    return { kind: "invalid", message: "请先准备当天的日历和文字内容。" };
  const old = modules.visual_and_rights?.looks.find((look) => look.imageSlot === input.imageSlot);
  const lookId =
    old?.lookId ?? scopedIdentifier(`look-library-${input.imageSlot}`, input.identityScope);
  const otherLookIds = new Set(
    modules.visual_and_rights?.looks
      .filter((look) => look.imageSlot !== input.imageSlot)
      .map((look) => look.lookId),
  );
  const replaceable = copy.outfitFormulas.filter(
    (item) =>
      item.kind === input.plan.formulaKind && !item.lookIds.some((id) => otherLookIds.has(id)),
  );
  const ownFormulaId = scopedIdentifier(`formula-library-${input.imageSlot}`, input.identityScope);
  let formulaId =
    (replaceable.find((item) => item.formulaId === old?.formulaId) ?? replaceable[0])?.formulaId ??
    ownFormulaId;
  // A manually edited legacy draft may share one formula across looks. Keep
  // that formula for its other users instead of rewriting their colors.
  if (
    copy.outfitFormulas.some(
      (item) => item.formulaId === formulaId && item.lookIds.some((id) => otherLookIds.has(id)),
    )
  ) {
    let suffix = 2;
    let candidateId = scopedIdentifier(
      `formula-library-${input.imageSlot}-${suffix}`,
      input.identityScope,
    );
    while (copy.outfitFormulas.some((item) => item.formulaId === candidateId)) {
      suffix++;
      candidateId = scopedIdentifier(
        `formula-library-${input.imageSlot}-${suffix}`,
        input.identityScope,
      );
    }
    formulaId = candidateId;
  }
  const formula = projectOutfitFormula(
    input.plan,
    input.fortuneDate,
    formulaId,
    lookId,
    colorBasisElement,
  );
  const look = {
    lookId,
    formulaId,
    imageSlot: input.imageSlot,
    requiredForPublish: input.imageSlot !== "optional",
    sortOrder: old?.sortOrder ?? SLOT_ORDER[input.imageSlot],
    title: input.plan.name,
    scenario: structuredClone(input.plan.scenario),
    audience: structuredClone(input.plan.audience),
    coverAssetId: input.asset.assetId,
    detailAssetIds: [],
    fallbackAssetId: input.fallbackAssetId,
    items: outfitPlanItems(input.plan),
    alternatives: structuredClone(input.plan.alternatives),
  };
  if (!isOutfitSchema("OutfitFormula", formula) || !isOutfitSchema("LookDraft", look))
    return { kind: "invalid", message: "方案无法完整展示，请检查单品、配色与降级图片。" };
  copy.outfitFormulas = copy.outfitFormulas
    .filter(
      (item) =>
        item.formulaId !== formulaId &&
        (item.formulaId !== ownFormulaId || item.lookIds.some((id) => otherLookIds.has(id))),
    )
    .map((item) => ({ ...item, lookIds: item.lookIds.filter((id) => id !== lookId) }));
  copy.outfitFormulas.push(formula);
  // A snapshot owns these revision strings; edits already increment draftRevision.
  copy.outfitVersion = "outfit-library-projection-v1";
  const visual = modules.visual_and_rights;
  if (visual === null)
    return { kind: "invalid", message: "请先准备当天两张必备图，再整体替换方案。" };
  visual.looks = [...visual.looks.filter((item) => item.imageSlot !== input.imageSlot), look].sort(
    (a, b) => a.sortOrder - b.sortOrder,
  );
  // Keep unused generic formulas as an unillustrated skeleton while a third
  // cover is missing, but never let them point at absent or reassigned looks.
  copy.outfitFormulas = copy.outfitFormulas.map((item) => ({
    ...item,
    lookIds: item.lookIds.filter((id) =>
      visual.looks.some((look) => look.lookId === id && look.formulaId === item.formulaId),
    ),
  }));
  if (visual.looks.length === 3)
    copy.outfitFormulas = copy.outfitFormulas.filter((item) => item.lookIds.length > 0);
  visual.assets = [
    ...visual.assets.filter((asset) => asset.assetId !== input.asset.assetId),
    structuredClone(input.asset),
  ];
  if (!isOutfitSchema("DraftModules", modules))
    return { kind: "invalid", message: "当天内容不完整，无法保存搭配。" };
  return { kind: "ready", modules };
}
