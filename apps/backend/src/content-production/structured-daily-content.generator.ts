import type { components } from "@five/api-contract";
import { isOutfitSchema } from "@five/api-contract/outfit-library";
import { createHash } from "node:crypto";
import { Solar } from "lunar-javascript";

import {
  CURRENT_CALENDAR_ALGORITHM_VERSION,
  CURRENT_CALENDAR_DATA_VERSION,
} from "../calendar/calendar-content.values";
import { CalendarRuleEngine, type TierCode } from "../calendar/calendar-rule-engine";
import {
  FIVE_ELEMENT_PRESENTATION,
  createFiveElementTiers,
} from "../calendar/five-element-presentation";
import { resolveGanzhiYearMonth } from "../calendar/ganzhi-year-month";
import { resolveDayColorBasis, type DayColorBasisDecision } from "../calendar/day-color-basis";
import { calculatePublicDailyResult } from "../calendar/public-daily-fortune";
import { CONTRACT_POSTER_TEMPLATE_VERSION } from "../poster/poster-template.values";

export type DraftModules = components["schemas"]["DraftModules"];
type CalendarAlgorithmModule = NonNullable<DraftModules["calendar_algorithm"]>;
type CopyAndFormulaModule = NonNullable<DraftModules["copy_and_formula"]>;
type OutfitFormula = CopyAndFormulaModule["outfitFormulas"][number];
type Tier = CalendarAlgorithmModule["tiers"][number];
type Audience = components["schemas"]["Audience"];

export function normalizeProductionAudiences(
  audiences: readonly Audience[] | undefined,
): readonly Audience[] | undefined {
  if (audiences === undefined) return undefined;
  if (!Array.isArray(audiences) || audiences.length === 0)
    throw new Error("Production audiences must contain at least one channel");
  const unique = new Map<string, Audience>();
  for (const audience of audiences) {
    if (
      !isOutfitSchema("Audience", audience) ||
      /\s/u.test(audience.code) ||
      Array.from(audience.code).some(
        (character) => character.charCodeAt(0) < 32 || character.charCodeAt(0) === 127,
      ) ||
      audience.label.trim().length === 0
    )
      throw new Error("Invalid production audience");
    if (!unique.has(audience.code)) unique.set(audience.code, { ...audience });
  }
  if (unique.size > 4) throw new Error("Too many production audience channels");
  return [...unique.values()];
}

const COPY_VERSION = "structured-copy-template-v1";
const OUTFIT_VERSION = "structured-outfit-template-v1";
const WEEKDAY_FORMATTER = new Intl.DateTimeFormat("zh-CN", {
  timeZone: "Asia/Shanghai",
  weekday: "long",
});
const GENERAL_AUDIENCE = { code: "adult_women", label: "成年女性" } as const;
const DAILY_SCENARIO = { code: "daily", label: "日常" } as const;
const COMMUTE_SCENARIO = { code: "commute", label: "通勤" } as const;

function requireAt<T>(values: readonly T[], index: number, label: string): T {
  const value = values[index];
  if (value === undefined) {
    throw new Error(`Missing ${label} at index ${index}`);
  }
  return value;
}

function requireTier(tiers: readonly Tier[], tierCode: TierCode): Tier {
  const tier = tiers.find((candidate) => candidate.tierCode === tierCode);
  if (tier === undefined) {
    throw new Error(`Missing ${tierCode} tier`);
  }
  return tier;
}

function parseFortuneDate(fortuneDate: string): readonly [number, number, number] {
  const [year, month, day] = fortuneDate.split("-").map(Number);
  if (year === undefined || month === undefined || day === undefined) {
    throw new RangeError(`Invalid fortune date: ${fortuneDate}`);
  }
  return [year, month, day];
}

function lunarDateText(fortuneDate: string): string {
  const [year, month, day] = parseFortuneDate(fortuneDate);
  const lunar = Solar.fromYmd(year, month, day).getLunar();
  return `${lunar.getMonthInChinese()}月${lunar.getDayInChinese()}`;
}

function displayDate(fortuneDate: string): Date {
  return new Date(`${fortuneDate}T12:00:00+08:00`);
}

function chineseDateText(fortuneDate: string): string {
  const [year, month, day] = parseFortuneDate(fortuneDate);
  return `${year}年${month}月${day}日`;
}

function createOutfitFormulas(tiers: readonly Tier[]): OutfitFormula[] {
  const daJi = requireTier(tiers, "da_ji");
  const ciJi = requireTier(tiers, "ci_ji");
  const ping = requireTier(tiers, "ping");
  const daJiPrimary = requireAt(daJi.colors, 0, "大吉主色");
  const daJiFamily = requireAt(daJi.colors, daJi.colors.length - 1, "大吉同色系");
  const ciJiPrimary = requireAt(ciJi.colors, 0, "次吉主色");
  const pingPrimary = requireAt(ping.colors, 0, "平色");

  return [
    {
      audience: GENERAL_AUDIENCE,
      disclaimer: "同色系深浅变化属于穿搭参考。",
      formulaId: "formula-mono-01",
      kind: "mono",
      lookIds: ["look-alt-01"],
      scenario: DAILY_SCENARIO,
      slots: [
        {
          colorCodes: [daJiPrimary.colorCode, daJiFamily.colorCode],
          garmentParts: ["上衣", "下装"],
          ratioPercent: 100,
          role: "primary",
          roleLabel: "主色",
          tierCode: "da_ji",
        },
      ],
      title: "大吉色同色系",
    },
    {
      audience: GENERAL_AUDIENCE,
      disclaimer: "双色比例可按场景灵活调整，不必固定百分比。",
      formulaId: "formula-dual-01",
      kind: "dual",
      lookIds: ["look-alt-02"],
      scenario: DAILY_SCENARIO,
      slots: [
        {
          colorCodes: [daJiPrimary.colorCode],
          garmentParts: ["上衣"],
          ratioPercent: null,
          role: "primary",
          roleLabel: "主色",
          tierCode: "da_ji",
        },
        {
          colorCodes: [ciJiPrimary.colorCode],
          garmentParts: ["下装"],
          ratioPercent: null,
          role: "secondary",
          roleLabel: "辅助色",
          tierCode: "ci_ji",
        },
      ],
      title: "大吉 × 次吉",
    },
    {
      audience: GENERAL_AUDIENCE,
      disclaimer: "60/30/10 为穿搭参考，不是五行推算规则。",
      formulaId: "formula-triple-01",
      kind: "triple",
      lookIds: ["look-main-01"],
      scenario: COMMUTE_SCENARIO,
      slots: [
        {
          colorCodes: [daJiPrimary.colorCode],
          garmentParts: ["上衣"],
          ratioPercent: 60,
          role: "primary",
          roleLabel: "主色",
          tierCode: "da_ji",
        },
        {
          colorCodes: [ciJiPrimary.colorCode],
          garmentParts: ["下装"],
          ratioPercent: 30,
          role: "secondary",
          roleLabel: "辅助色",
          tierCode: "ci_ji",
        },
        {
          colorCodes: [pingPrimary.colorCode],
          garmentParts: ["鞋包", "配饰"],
          ratioPercent: 10,
          role: "accent",
          roleLabel: "点缀色",
          tierCode: "ping",
        },
      ],
      title: "60/30/10 通勤搭配",
    },
  ];
}

function colorNames(tier: Tier): string {
  return tier.colors.map((color) => color.name).join("、");
}

function channelIdentifier(base: string, audienceCode: string): string {
  const readable = `${base}-${audienceCode}`;
  // Audience codes and opaque references have different length limits. Keep
  // stable identities for custom internal channels without truncation aliases.
  return isOutfitSchema("OpaqueId", readable)
    ? readable
    : `channel-${createHash("sha256")
        .update(JSON.stringify([base, audienceCode]))
        .digest("hex")}`;
}

export class StructuredDailyContentGenerator {
  generate(
    fortuneDate: string,
    colorBasis?: DayColorBasisDecision,
    audiences?: readonly Audience[],
  ): DraftModules {
    const channels = normalizeProductionAudiences(audiences);
    const answer = new CalendarRuleEngine().evaluate(fortuneDate);
    const basis = resolveDayColorBasis(fortuneDate, colorBasis);
    if (basis === null)
      throw new Error("The color basis decision does not belong to this date's calendar");
    const tiers = createFiveElementTiers(basis.element);
    const daJi = requireTier(tiers, "da_ji");
    const ciJi = requireTier(tiers, "ci_ji");
    const dayElementLabel = FIVE_ELEMENT_PRESENTATION[answer.dayElement].label;
    const colorElementLabel = FIVE_ELEMENT_PRESENTATION[basis.element].label;
    const colorBasisLabel =
      colorBasis?.mode === "manual"
        ? `本日人工配色依据：${colorElementLabel}`
        : `${dayElementLabel}日`;

    const modules: DraftModules = {
      calendar_algorithm: {
        ...(colorBasis === undefined ? {} : { colorBasis: structuredClone(colorBasis) }),
        algorithmVersion: CURRENT_CALENDAR_ALGORITHM_VERSION,
        publicDaily: (() => {
          const result = calculatePublicDailyResult(fortuneDate, basis.element);
          return {
            fortune: result.fortune,
            numbers: { ...result.numbers, values: [...result.numbers.values] },
            zodiacs: {
              algorithmVersion: result.zodiacs.algorithmVersion,
              items: result.zodiacs.items.map(({ name, iconKey }) => ({ name, iconKey })),
            },
          };
        })(),
        calendar: {
          ...resolveGanzhiYearMonth(fortuneDate),
          branch: answer.dayBranch,
          dayElement: answer.dayElement,
          dayElementLabel,
          ganzhiDay: answer.ganzhiDay,
          lunarDateText: lunarDateText(fortuneDate),
          weekdayText: WEEKDAY_FORMATTER.format(displayDate(fortuneDate)),
        },
        calendarDataVersion: CURRENT_CALENDAR_DATA_VERSION,
        calendarRuleVersion: answer.calendarRuleVersion,
        tiers,
      },
      copy_and_formula: {
        balanceSuggestion: {
          accessoryExamples: ["丝巾", "包", "鞋", "耳饰"],
          description: "可以用当日大吉色的普通配饰做小面积补充，不需要整套换衣。",
          preferredTierCode: "da_ji",
          title: "已经穿了注意色",
        },
        basis: {
          disclaimer: "内容基于传统文化规则整理，仅供穿搭参考。",
          steps: [
            `今日干支为${answer.ganzhiDay}`,
            `日柱地支取${answer.dayBranch}`,
            `${answer.dayBranch}属${dayElementLabel}，因此今日为${dayElementLabel}日`,
            ...(colorBasis?.mode === "manual"
              ? [
                  `本日由维护者将配色依据设为${colorElementLabel}，以下五档按此依据推导；原始历法结果保留。`,
                ]
              : []),
          ],
        },
        copyVersion: COPY_VERSION,
        outfitFormulas: createOutfitFormulas(tiers),
        outfitVersion: OUTFIT_VERSION,
        share: {
          copyText: [
            `${chineseDateText(fortuneDate)} · ${colorBasisLabel}`,
            ...tiers.map((tier) => `${tier.algorithmLabel}：${colorNames(tier)}`),
            "内容基于传统文化规则整理，仅供穿搭参考。",
          ].join("\n"),
          posterJobEndpoint: "/api/v1/poster-jobs",
          posterTemplateVersion: CONTRACT_POSTER_TEMPLATE_VERSION,
          summaryText: `${colorBasis === undefined || colorBasis.mode === "automatic" ? `今日${dayElementLabel}日` : colorBasisLabel}，优先参考${colorNames(daJi)}；${colorNames(ciJi)}可作为稳妥选择。`,
        },
      },
      poster_consistency: null,
      visual_and_rights: null,
    };
    if (channels === undefined) return modules;
    const baseCopy = modules.copy_and_formula!;
    modules.audience_channels = channels.map((audience) => ({
      audience: { ...audience },
      copy_and_formula: {
        ...structuredClone(baseCopy),
        outfitFormulas: baseCopy.outfitFormulas.map((formula) => ({
          ...structuredClone(formula),
          audience: { ...audience },
          formulaId: channelIdentifier(formula.formulaId, audience.code),
          lookIds: formula.lookIds.map((lookId) => channelIdentifier(lookId, audience.code)),
          title: `${audience.label} · ${formula.title}`,
        })),
      },
      visual_and_rights: {
        assetManifestVersion: "pending-channel-selection-v1",
        assets: [],
        looks: [],
        rightsRecords: [],
      },
    }));
    const compatibility =
      modules.audience_channels.find(
        (channel) => channel.audience.code === GENERAL_AUDIENCE.code,
      ) ?? modules.audience_channels[0]!;
    modules.copy_and_formula = structuredClone(compatibility.copy_and_formula);
    return modules;
  }
}
