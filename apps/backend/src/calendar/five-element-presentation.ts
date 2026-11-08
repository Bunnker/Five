import type { components } from "@five/api-contract";

import { resolveFiveElementTiers, type FiveElement, type TierCode } from "./five-element-relations";

type Tier = components["schemas"]["Tier"];

export interface FiveElementPresentation {
  readonly colors: Tier["colors"];
  readonly label: Tier["elementLabel"];
}

export const FIVE_ELEMENT_PRESENTATION: Readonly<Record<FiveElement, FiveElementPresentation>> = {
  earth: {
    colors: [
      { colorCode: "yellow", name: "黄色" },
      { colorCode: "coffee", name: "咖色" },
      { colorCode: "brown", name: "棕色" },
      { colorCode: "khaki", name: "卡其" },
      { colorCode: "dark_brown_family", name: "褐色系" },
    ],
    label: "土",
  },
  fire: {
    colors: [
      { colorCode: "red", name: "红色" },
      { colorCode: "orange", name: "橙色" },
      { colorCode: "purple", name: "紫色" },
      { colorCode: "pink_family", name: "粉色系" },
    ],
    label: "火",
  },
  metal: {
    colors: [
      { colorCode: "white", name: "白色" },
      { colorCode: "ivory", name: "乳白" },
      { colorCode: "silver", name: "银色" },
      { colorCode: "gold", name: "金色" },
      { colorCode: "light_family", name: "浅色系" },
    ],
    label: "金",
  },
  water: {
    colors: [
      { colorCode: "black", name: "黑色" },
      { colorCode: "navy", name: "藏青" },
      { colorCode: "royal_blue", name: "宝蓝" },
      { colorCode: "dark_green", name: "墨绿" },
      { colorCode: "dark_gray_family", name: "深灰系" },
    ],
    label: "水",
  },
  wood: {
    colors: [
      { colorCode: "green", name: "绿色" },
      { colorCode: "cyan", name: "青色" },
      { colorCode: "emerald", name: "翠色" },
      { colorCode: "lake_blue", name: "湖蓝" },
      { colorCode: "light_green_family", name: "浅绿系" },
    ],
    label: "木",
  },
};

export const TIER_PRESENTATION: Readonly<
  Record<TierCode, Pick<Tier, "algorithmLabel" | "displayLabel" | "displaySection" | "rank">>
> = {
  bu_li: {
    algorithmLabel: "不利",
    displayLabel: "注意",
    displaySection: "attention",
    rank: 5,
  },
  ci_ji: {
    algorithmLabel: "次吉",
    displayLabel: "稳妥选择",
    displaySection: "primary",
    rank: 2,
  },
  da_ji: {
    algorithmLabel: "大吉",
    displayLabel: "今日优先",
    displaySection: "primary",
    rank: 1,
  },
  jiao_cha: {
    algorithmLabel: "较差",
    displayLabel: "注意",
    displaySection: "attention",
    rank: 4,
  },
  ping: {
    algorithmLabel: "平",
    displayLabel: "日常可穿",
    displaySection: "primary",
    rank: 3,
  },
};

export const TIER_CODES_IN_RANK_ORDER = [
  "da_ji",
  "ci_ji",
  "ping",
  "jiao_cha",
  "bu_li",
] as const satisfies readonly TierCode[];

function relationText(
  tierCode: TierCode,
  dayElement: FiveElement,
  tierElement: FiveElement,
): string {
  const dayLabel = FIVE_ELEMENT_PRESENTATION[dayElement].label;
  const tierLabel = FIVE_ELEMENT_PRESENTATION[tierElement].label;
  const relations: Readonly<Record<TierCode, string>> = {
    bu_li: `${dayLabel}克${tierLabel}`,
    ci_ji: `${dayLabel}与${tierLabel}同类`,
    da_ji: `${dayLabel}生${tierLabel}`,
    jiao_cha: `${tierLabel}生${dayLabel}`,
    ping: `${tierLabel}克${dayLabel}`,
  };
  return relations[tierCode];
}

function explanation(
  tierCode: TierCode,
  dayElement: FiveElement,
  tierElement: FiveElement,
): string {
  const dayLabel = FIVE_ELEMENT_PRESENTATION[dayElement].label;
  const tierLabel = FIVE_ELEMENT_PRESENTATION[tierElement].label;
  const relation = relationText(tierCode, dayElement, tierElement);
  const explanations: Readonly<Record<TierCode, string>> = {
    bu_li: "今日建议减少使用；已经穿了可用大吉色小配饰做平衡。",
    ci_ji: "与今日五行相同，作为稳妥选择。",
    da_ji: `今日${dayLabel}日，${relation}，${tierLabel}为大吉。`,
    jiao_cha: "今日建议降低大面积使用比例；已经穿了可用大吉色小配饰做平衡。",
    ping: "适合作为日常穿搭参考。",
  };
  return explanations[tierCode];
}

export function createFiveElementTiers(dayElement: FiveElement): Tier[] {
  return resolveFiveElementTiers(dayElement).map((tier) => {
    const element = FIVE_ELEMENT_PRESENTATION[tier.element];
    return {
      ...TIER_PRESENTATION[tier.tierCode],
      colors: element.colors.map((color) => ({ ...color })),
      element: tier.element,
      elementLabel: element.label,
      explanation: explanation(tier.tierCode, dayElement, tier.element),
      relationText: relationText(tier.tierCode, dayElement, tier.element),
      tierCode: tier.tierCode,
    };
  });
}
