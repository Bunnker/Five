import type { components } from "@five/api-contract";
import { CalendarRuleEngine } from "../calendar/calendar-rule-engine";
import { FIVE_ELEMENT_PRESENTATION } from "../calendar/five-element-presentation";
import { PublicContentContextResolver } from "../public-content/public-content-context-resolver";
import { parseFortuneDate, shiftFortuneDate } from "../public-content/public-content-date";
import { RequestContextResolver } from "../request-context/request-context-resolver";
import { isOutsidePublicRetention } from "./daily-content.service";
import { isPublicOutfitDate } from "./public-outfit-visibility";
import type { PublishedContentReader } from "./today-content.service";
import { TodayCachePolicy } from "./today-cache-policy";

type Summary = components["schemas"]["PublicCalendarSummary"];
type Day = components["schemas"]["PublicCalendarDay"];
export function calendarSummaryDates(start: unknown, end: unknown): string[] | null {
  if (typeof start !== "string" || typeof end !== "string") return null;
  try {
    parseFortuneDate(start);
    parseFortuneDate(end);
  } catch {
    return null;
  }
  const count = (Date.parse(`${end}T00:00:00Z`) - Date.parse(`${start}T00:00:00Z`)) / 86400000 + 1;
  return count >= 1 && count <= 42
    ? Array.from({ length: count }, (_, i) => shiftFortuneDate(start, i))
    : null;
}
const weekdays = ["星期日", "星期一", "星期二", "星期三", "星期四", "星期五", "星期六"] as const;
export class CalendarSummaryService {
  constructor(
    private readonly context: RequestContextResolver,
    private readonly publicContext: PublicContentContextResolver,
    private readonly reader: PublishedContentReader,
    private readonly cache: TodayCachePolicy,
    private readonly calendar = new CalendarRuleEngine(),
  ) {}
  async read(dates: readonly string[]): Promise<{ body: Summary; cacheControl: string }> {
    if (!dates.length || dates.length > 42) throw new RangeError("Invalid calendar range");
    const requestContext = this.context.resolve();
    const publicContentContext = this.publicContext.resolve(requestContext);
    const tomorrow = shiftFortuneDate(requestContext.civilDate, 1);
    const days: Day[] = [];
    // Reuse the exact safe public projection, with bounded database concurrency.
    for (let offset = 0; offset < dates.length; offset += 4) {
      days.push(
        ...(await Promise.all(
          dates.slice(offset, offset + 4).map(async (fortuneDate): Promise<Day> => {
            const answer = this.calendar.evaluate(fortuneDate);
            const content =
              !isPublicOutfitDate(fortuneDate, requestContext) ||
              isOutsidePublicRetention(fortuneDate, publicContentContext.servedFortuneDate)
                ? null
                : await this.reader.findActiveByFortuneDate(fortuneDate);
            const weekday = new Date(`${fortuneDate}T00:00:00Z`).getUTCDay();
            const weekdayText = weekdays[weekday]!;
            const short = ["周日", "周一", "周二", "周三", "周四", "周五", "周六"] as const;
            return {
              fortuneDate,
              weekdayText,
              dateLabel:
                fortuneDate === requestContext.civilDate
                  ? "今天"
                  : fortuneDate === tomorrow
                    ? "明天"
                    : short[weekday]!,
              dayElement: answer.dayElement,
              dayElementLabel: FIVE_ELEMENT_PRESENTATION[answer.dayElement].label,
              contentAvailable: content !== null,
              ...(content?.colorBasis ? { colorBasis: content.colorBasis } : {}),
            };
          }),
        )),
      );
    }
    return {
      body: {
        startDate: dates[0]!,
        endDate: dates.at(-1)!,
        requestContext,
        publicContentContext,
        days,
      },
      cacheControl: this.cache.calculate(
        requestContext,
        `${publicContentContext.servedFortuneDate}T18:00:00+08:00`,
        publicContentContext,
      ).cacheControl,
    };
  }
}
