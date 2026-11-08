import type { components } from "@five/api-contract";
import { isPublicColorBasis, COLOR_BASIS_LABELS } from "@five/api-contract/color-basis";
import { adjacentDate, isCalendarDate } from "./public-calendar";
import { representationTtl } from "./public-representation";
export type PublicCalendarSummary = components["schemas"]["PublicCalendarSummary"];
export type PublicCalendarDay = components["schemas"]["PublicCalendarDay"];
export type CalendarTransport = (path: string) => Promise<{
  status: number;
  data: unknown;
  headers: Record<string, string | number>;
  elapsedMs: number;
}>;
function record(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}
export function parseCalendarSummary(
  value: unknown,
  start: string,
  end: string,
): PublicCalendarSummary | null {
  if (
    !record(value) ||
    value.startDate !== start ||
    value.endDate !== end ||
    !record(value.requestContext) ||
    !record(value.publicContentContext) ||
    !Array.isArray(value.days)
  )
    return null;
  if (
    typeof value.requestContext.civilDate !== "string" ||
    !isCalendarDate(value.requestContext.civilDate) ||
    typeof value.publicContentContext.servedFortuneDate !== "string" ||
    !isCalendarDate(value.publicContentContext.servedFortuneDate)
  )
    return null;
  const count = (Date.parse(`${end}T00:00:00Z`) - Date.parse(`${start}T00:00:00Z`)) / 86400000 + 1;
  if (count < 1 || count > 42 || value.days.length !== count) return null;
  const labels = COLOR_BASIS_LABELS;
  for (const [i, day] of value.days.entries()) {
    if (
      !record(day) ||
      day.fortuneDate !== adjacentDate(start, i) ||
      !Object.prototype.hasOwnProperty.call(labels, String(day.dayElement)) ||
      labels[day.dayElement as keyof typeof labels] !== day.dayElementLabel ||
      typeof day.contentAvailable !== "boolean" ||
      typeof day.dateLabel !== "string" ||
      !["今天", "明天", "周一", "周二", "周三", "周四", "周五", "周六", "周日"].includes(
        day.dateLabel,
      ) ||
      typeof day.weekdayText !== "string" ||
      !/^星期[一二三四五六日]$/.test(day.weekdayText) ||
      (day.colorBasis !== undefined && !isPublicColorBasis(day.colorBasis))
    )
      return null;
  }
  return value as unknown as PublicCalendarSummary;
}
export async function loadCalendarSummary(
  start: string,
  end: string,
  transport: CalendarTransport,
): Promise<{ summary: PublicCalendarSummary; ttlMs: number } | null> {
  if (!isCalendarDate(start) || !isCalendarDate(end)) return null;
  try {
    const response = await transport(`/api/v1/calendar?startDate=${start}&endDate=${end}`);
    if (response.status !== 200) return null;
    const summary = parseCalendarSummary(response.data, start, end);
    const ttlMs = representationTtl(response);
    return summary && ttlMs > 0 ? { summary, ttlMs } : null;
  } catch {
    return null;
  }
}
export function calendarDateLabel(date: string, civilDate?: string): string {
  if (civilDate && date === civilDate) return "今天";
  if (civilDate && date === adjacentDate(civilDate, 1)) return "明天";
  return isCalendarDate(date)
    ? ["周日", "周一", "周二", "周三", "周四", "周五", "周六"][
        new Date(`${date}T00:00:00Z`).getUTCDay()
      ]!
    : "";
}
export function calendarElement(day: PublicCalendarDay | undefined): string {
  return day?.colorBasis?.elementLabel ?? day?.dayElementLabel ?? "—";
}
