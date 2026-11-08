import type { components } from "@five/api-contract";

type GanzhiCalendar = Partial<
  Pick<components["schemas"]["CalendarInfo"], "ganzhiYear" | "ganzhiMonth" | "ganzhiDay">
>;

/** 仅格式化服务端给出的干支，不换算日期，也不补算缺失的年月。 */
export function formatGanzhiLine(calendar: GanzhiCalendar | null | undefined): string {
  if (!calendar) return "";
  const label = (value: string | undefined, unit: string): string => {
    const stem = (typeof value === "string" ? value : "")
      .trim()
      .replace(new RegExp(`${unit}+$`), "");
    return stem ? `${stem}${unit}` : "";
  };
  const day = label(calendar.ganzhiDay, "日");
  const year = label(calendar.ganzhiYear, "年");
  const month = label(calendar.ganzhiMonth, "月");
  return year && month ? [year, month, day].filter(Boolean).join(" ") : day;
}
