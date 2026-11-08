import type { components } from "@five/api-contract";
import { COLOR_BASIS_LABELS } from "@five/api-contract/color-basis";
import { adjacentDate } from "../lib/public-calendar";
import { calendarDateLabel } from "../lib/public-calendar-summary";
export function publicCalendarFixture(
  startDate = "2026-09-13",
  endDate = "2026-09-19",
  element?: components["schemas"]["ElementCode"],
): components["schemas"]["PublicCalendarSummary"] {
  const known: Record<string, components["schemas"]["ElementCode"]> = {
    "2026-09-13": "wood",
    "2026-09-14": "wood",
    "2026-09-15": "earth",
    "2026-09-16": "fire",
    "2026-09-17": "fire",
    "2026-09-18": "earth",
    "2026-09-19": "metal",
  };
  const count = (Date.parse(endDate) - Date.parse(startDate)) / 86400000 + 1;
  return {
    startDate,
    endDate,
    requestContext: {
      civilDate: "2026-09-16",
      fortuneDate: "2026-09-16",
      responseGeneratedAt: "2026-09-16T10:00:00+08:00",
      timezone: "Asia/Shanghai",
      dayBoundary: "23:00",
      shichen: "巳",
      crossedDayBoundary: false,
    },
    publicContentContext: {
      servedFortuneDate: "2026-09-16",
      switchBoundary: "18:00",
      advancedFromCivilDate: false,
    },
    days: Array.from({ length: count }, (_, i) => {
      const date = adjacentDate(startDate, i);
      const code = element ?? known[date] ?? "wood";
      return {
        fortuneDate: date,
        weekdayText: (
          ["星期日", "星期一", "星期二", "星期三", "星期四", "星期五", "星期六"] as const
        )[new Date(date + "T00:00:00Z").getUTCDay()]!,
        dateLabel: calendarDateLabel(
          date,
          "2026-09-16",
        ) as components["schemas"]["PublicCalendarDay"]["dateLabel"],
        dayElement: code,
        dayElementLabel: COLOR_BASIS_LABELS[code],
        contentAvailable: date !== "2026-09-19",
      };
    }),
  };
}
