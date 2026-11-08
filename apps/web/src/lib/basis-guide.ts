import type {
  AttentionGroupData,
  DecisionCardData,
  TodayBasisData,
  PublicDailyContentData,
} from "./today";

export type BasisTierData = AttentionGroupData | DecisionCardData;

export interface BasisGuideData {
  basis: TodayBasisData;
  contentVersion: string;
  dayElementLabel: string;
  colorBasis?: PublicDailyContentData["content"]["colorBasis"];
  steps: Array<{
    description: string;
    label: "今日干支" | "日柱地支" | "当日五行" | "历法日五行" | "人工配色依据";
    value: string;
  }>;
  tiers: [
    DecisionCardData,
    DecisionCardData,
    DecisionCardData,
    AttentionGroupData,
    AttentionGroupData,
  ];
}

export function toBasisGuideData(today: PublicDailyContentData | null): BasisGuideData | null {
  if (
    today === null ||
    today.basis === null ||
    today.basis === undefined ||
    today.daJiCard === null ||
    today.ciJiCard === null ||
    today.pingCard === null ||
    today.attentionSection === null ||
    today.basis.steps.length !== (today.content.colorBasis?.mode === "manual" ? 4 : 3)
  ) {
    return null;
  }

  const { branch, dayElementLabel, ganzhiDay } = today.content.calendar;
  const manualBasis =
    today.content.colorBasis?.mode === "manual" ? today.content.colorBasis : undefined;
  const versions = [
    today.basis.contentVersion,
    today.daJiCard.contentVersion,
    today.ciJiCard.contentVersion,
    today.pingCard.contentVersion,
    today.attentionSection.contentVersion,
  ];
  if (
    !versions.every((version) => version === versions[0]) ||
    !today.basis.steps[0].includes(ganzhiDay) ||
    !today.basis.steps[1].includes(branch) ||
    !today.basis.steps[2].includes(branch) ||
    !today.basis.steps[2]!.includes(dayElementLabel) ||
    (manualBasis !== undefined && !today.basis.steps[3]?.includes(manualBasis.elementLabel))
  ) {
    return null;
  }

  return {
    basis: today.basis,
    contentVersion: today.basis.contentVersion,
    dayElementLabel,
    ...(manualBasis === undefined ? {} : { colorBasis: manualBasis }),
    steps: [
      {
        description: today.basis.steps[0],
        label: "今日干支",
        value: `${ganzhiDay}日`,
      },
      {
        description: today.basis.steps[1],
        label: "日柱地支",
        value: branch,
      },
      {
        description: today.basis.steps[2],
        label: manualBasis ? "历法日五行" : "当日五行",
        value: `${dayElementLabel}日`,
      },
      ...(manualBasis
        ? [
            {
              label: "人工配色依据" as const,
              value: manualBasis.elementLabel,
              description: today.basis.steps[3]!,
            },
          ]
        : []),
    ],
    tiers: [
      today.daJiCard,
      today.ciJiCard,
      today.pingCard,
      today.attentionSection.groups[0],
      today.attentionSection.groups[1],
    ],
  };
}
