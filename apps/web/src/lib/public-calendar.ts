// Only Gregorian navigation geometry. Business dates, five elements and access come from the API.
export function isCalendarDate(value: string): boolean {
  if (!/^[1-9]\d{3}-\d{2}-\d{2}$/.test(value)) return false;
  const parsed = new Date(`${value}T00:00:00Z`);
  return Number.isFinite(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
}

export function adjacentDate(date: string, delta: number): string {
  if (!isCalendarDate(date)) return date;
  const parsed = new Date(`${date}T00:00:00Z`);
  parsed.setUTCDate(parsed.getUTCDate() + delta);
  const next = parsed.toISOString().slice(0, 10);
  return isCalendarDate(next) ? next : date;
}

export function calendarWeek(selected: string): string[] {
  return isCalendarDate(selected)
    ? [...new Set(Array.from({ length: 7 }, (_, index) => adjacentDate(selected, index - 3)))]
    : [];
}

export function calendarForwardWeek(civilDate: string): string[] {
  return calendarForwardDays(civilDate, 6);
}

/** Public outfit navigation window: today plus the next 30 civil dates. */
export const PUBLIC_FUTURE_OUTFIT_DAYS = 30;

export function calendarForwardDays(civilDate: string, futureDays: number): string[] {
  if (!isCalendarDate(civilDate) || !Number.isInteger(futureDays) || futureDays < 0) return [];
  return Array.from({ length: futureDays + 1 }, (_, index) => adjacentDate(civilDate, index));
}

export function calendarMonth(
  month: string,
): Array<{ date: string; day: number; outside: boolean }> {
  const first = `${month}-01`;
  if (!isCalendarDate(first)) return [];
  const parsed = new Date(`${first}T00:00:00Z`);
  const leading = (parsed.getUTCDay() + 6) % 7;
  const [year, mon] = month.split("-").map(Number);
  const count = new Date(Date.UTC(year, mon, 0)).getUTCDate();
  return Array.from({ length: Math.ceil((leading + count) / 7) * 7 }, (_, index) => {
    const date = adjacentDate(first, index - leading);
    return { date, day: Number(date.slice(8)), outside: date.slice(0, 7) !== month };
  }).filter((cell, index, cells) => cells.findIndex((other) => other.date === cell.date) === index);
}

export function adjacentMonth(month: string, delta: number): string {
  if (!isCalendarDate(`${month}-01`)) return month;
  const parsed = new Date(`${month}-01T00:00:00Z`);
  parsed.setUTCMonth(parsed.getUTCMonth() + delta);
  const first = parsed.toISOString().slice(0, 10);
  return isCalendarDate(first) ? first.slice(0, 7) : month;
}
