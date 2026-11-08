import { isReviewedColorCode, reviewedColorPalette } from "../../../web/src/lib/color-palette";
import type { Color, ContentView, LookView } from "./content";

type Formula = ContentView["formulas"][number];
export type LookDetailSlot = {
  key: string;
  roleLabel: string;
  partLabel: string;
  colors: Color[];
  descriptions: string[];
  ratioLabel: string;
  ratioPercent: number;
  value: string;
  isLight: boolean;
};
export type LookDetail = {
  title: string;
  scenario: string;
  audience: string;
  mono: boolean;
  ratioLabel: string;
  showRatioBar: boolean;
  colors: Color[];
  slots: LookDetailSlot[];
  summaryItems: string[];
  otherItems: string[];
  alternatives: string[];
  disclaimer: string;
};

function unique(values: string[]): string[] {
  return [...new Set(values.map((value) => value.trim()).filter(Boolean))];
}

function colorFor(code: string, look: LookView): Color | null {
  const known = look.colors.find((color) => color.colorCode === code);
  if (known) return known;
  return isReviewedColorCode(code) ? { colorCode: code, ...reviewedColorPalette[code] } : null;
}

function itemDescription(item: LookView["items"][number]): string {
  const description = item.description.trim();
  return description.includes(item.categoryLabel)
    ? description
    : `${item.categoryLabel} · ${description}`;
}

function repeatsSlotParts(description: string, slot: Formula["slots"][number]): boolean {
  const match = description.trim().match(/^(主色|辅色|辅助色|点缀色|点缀)\s*[：:]\s*(.+)$/);
  if (!match) return false;
  const roleNames = {
    primary: ["主色"],
    secondary: ["辅色", "辅助色"],
    accent: ["点缀", "点缀色"],
  };
  if (!roleNames[slot.role].includes(match[1])) return false;
  const describedParts = unique(match[2].split(/[、，,]/)).sort();
  const slotParts = unique(slot.garmentParts).sort();
  return (
    describedParts.length === slotParts.length &&
    describedParts.every((part, index) => part === slotParts[index])
  );
}

/** 展示只投影当前图文方案；缺失比例不补数，也不把配方当成五行计算规则。 */
export function projectLookDetail(
  look: LookView | null,
  suppliedFormula: Formula | null,
): LookDetail | null {
  if (!look) return null;
  const formula = suppliedFormula?.formulaId === look.formulaId ? suppliedFormula : null;
  const mono = formula?.kind === "mono";
  const represented = new Set<number>();
  const slots: LookDetailSlot[] = (formula?.slots ?? []).map((slot, index) => {
    const colors = unique(slot.colorCodes)
      .map((code) => colorFor(code, look))
      .filter((color): color is Color => color !== null);
    const descriptions: string[] = [];
    look.items.forEach((item, itemIndex) => {
      if (
        !slot.colorCodes.includes(item.colorCode) ||
        !slot.garmentParts.includes(item.categoryLabel)
      )
        return;
      represented.add(itemIndex);
      const color = colorFor(item.colorCode, look);
      // “上衣 / 红色 / 红色上衣”只展示部位与色名；真正的版型细节仍保留。
      const basic = `${color?.name ?? ""}${item.categoryLabel}`;
      if (
        item.description.replace(/[\s·、]/g, "") !== basic &&
        !repeatsSlotParts(item.description, slot)
      )
        descriptions.push(itemDescription(item));
    });
    const ratio = slot.ratioPercent;
    const validRatio =
      typeof ratio === "number" && Number.isFinite(ratio) && ratio > 0 && ratio <= 100;
    return {
      key: `${slot.role}-${index}`,
      roleLabel: mono ? "" : slot.roleLabel,
      partLabel: unique(slot.garmentParts).join("、"),
      colors,
      descriptions: unique(descriptions),
      ratioLabel: !mono && validRatio ? `约${ratio}%` : "",
      ratioPercent: !mono && validRatio ? ratio : 0,
      value: colors[0]?.value ?? "transparent",
      isLight: colors[0]?.isLight ?? false,
    };
  });
  const colors = [
    ...new Map(
      slots.flatMap((slot) => slot.colors).map((color) => [color.colorCode, color]),
    ).values(),
  ];
  return {
    title: look.title.replace(/(?:主方案|备选方案)$/, "").trim() || look.title,
    scenario: look.scenario.label,
    audience: look.audience.label === "通用" ? "" : look.audience.label,
    mono,
    ratioLabel: mono
      ? "同色系搭配"
      : formula?.kind === "dual"
        ? "双色搭配"
        : formula?.kind === "triple"
          ? "三色搭配"
          : "配色参考",
    showRatioBar:
      !mono &&
      slots.length > 0 &&
      slots.every((slot) => slot.ratioPercent > 0 && slot.colors.length > 0) &&
      slots.reduce((sum, slot) => sum + slot.ratioPercent, 0) === 100,
    colors: colors.length ? colors : look.colors,
    slots,
    summaryItems: unique(look.items.map(itemDescription)),
    otherItems: unique(
      look.items.filter((_, index) => !represented.has(index)).map(itemDescription),
    ),
    alternatives: unique(look.alternatives.map((alternative) => alternative.description)),
    disclaimer: formula?.disclaimer ?? "",
  };
}
