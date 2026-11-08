import { tierGuidance } from "../../../web/src/lib/tier-guidance";
import { calendarMonth, adjacentMonth } from "../../../web/src/lib/public-calendar";
import { formatGanzhiLine } from "./calendar-display";
import type { Color, ContentView, TierView } from "./content";
import { elementStyle, silkSwatch } from "./visual-assets";

export type HomeAccess =
  "free" | "unlocked" | "soon" | "locked" | "preparing" | "unavailable" | "queryable";
export type HomeDate = {
  date: string;
  day: number;
  label: string;
  access: HomeAccess;
  element: string;
};
export type HomeDateCell = HomeDate & {
  active: boolean;
  outside: boolean;
  disabled: boolean;
  statusText: string;
  elementStyle: string;
  activeStyle: string;
};
export type TierGuide = { summary: string; advice: string };
export type HomeTier = TierView & { guide: TierGuide; expanded: boolean; roleLabel: string };

/** 用户首页看到的是行动建议标签，五行元素仍保留在服务端契约和详情依据中。 */
export function tierRoleLabel(tierCode: TierView["tierCode"]): string {
  switch (tierCode) {
    case "da_ji":
      return "贵人色";
    case "ci_ji":
      return "合作色";
    case "ping":
      return "奋斗色";
    case "jiao_cha":
      return "消耗色";
    case "bu_li":
      return "避让色";
  }
}

export function shortWeekday(text: string): string {
  return text.replace(/^星期/, "周").replace("周天", "周日");
}

export function homeDateCell(day: HomeDate, selected: string, outside = false): HomeDateCell {
  const colorStyle = day.element ? elementStyle(day.element) : "";
  return {
    ...day,
    label: shortWeekday(day.label),
    elementStyle: colorStyle,
    activeStyle:
      day.date === selected
        ? colorStyle.replace("color:", "background-color:") +
          colorStyle.replace("color:", "border-color:")
        : "",
    active: day.date === selected,
    outside,
    disabled: day.access === "unavailable",
    statusText: day.element || (day.access === "queryable" ? "—" : ""),
  };
}

// 仅排布公历网格，不根据设备时间推进业务日，也不推算五行。
export function homeCalendar(
  dates: HomeDate[],
  selected: string,
  month: string,
  queryable = false,
): HomeDateCell[] {
  return calendarMonth(month).map(({ date, day, outside }) => {
    const known = dates.find((item) => item.date === date);
    return homeDateCell(
      known ?? {
        date,
        day,
        label: "",
        access: queryable ? "queryable" : "unavailable",
        element: "",
      },
      selected,
      outside,
    );
  });
}

export function shiftedMonth(month: string, delta: number): string {
  return adjacentMonth(month, delta);
}

export function tierGuideCopy(view: ContentView, tier: TierView, isToday: boolean): TierGuide {
  return tierGuidance(tier, view.tiers[0]?.colors[0]?.name ?? "首选色", isToday);
}

export function homeContent(view: ContentView | null, expandedTier = "", isToday = false) {
  const first = view?.tiers[0];
  const firstColors: Color[] = first?.colors ?? [];
  const elementLabel = view?.colorBasis?.elementLabel ?? view?.calendar.dayElementLabel ?? "";
  return {
    heroWeekday: shortWeekday(view?.calendar.weekdayText ?? ""),
    heroGanzhiLine: formatGanzhiLine(view?.calendar),
    heroElementStyle: elementStyle(elementLabel),
    heroElementLabel: elementLabel,
    heroBasisNotice:
      view?.colorBasis?.mode === "manual"
        ? `人工配色依据 · 历法日五行为${view.calendar.dayElementLabel}`
        : "",
    heroColors: firstColors.map((color) => silkSwatch(color, first?.elementLabel ?? "")),
    homeTiers:
      view?.tiers.map((tier): HomeTier => ({
        ...tier,
        guide: tierGuideCopy(view, tier, isToday),
        expanded: tier.tierCode === expandedTier,
        roleLabel: tierRoleLabel(tier.tierCode),
      })) ?? [],
  };
}
