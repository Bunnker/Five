import { describe, expect, it, vi } from "vitest";
import { CalendarSummaryService, calendarSummaryDates } from "./calendar-summary.service";
import { CalendarSummaryController } from "./calendar-summary.controller";
import { RequestContextResolver } from "../request-context/request-context-resolver";
import { PublicContentContextResolver } from "../public-content/public-content-context-resolver";
import { TodayCachePolicy } from "./today-cache-policy";
import { DemoPublishedContentReader } from "./demo-published-content.reader";
function service(at = "2026-09-16T09:00:00+08:00") {
  const read = vi.fn(async (date: string) => {
    if (date !== "2026-09-18") return null;
    const content = await new DemoPublishedContentReader().findActiveByFortuneDate(date);
    if (!content) throw new Error("Missing local fixture");
    content.colorBasis = { mode: "manual", element: "wood", elementLabel: "木" };
    return content;
  });
  return {
    read,
    summary: new CalendarSummaryService(
      new RequestContextResolver({ now: () => new Date(at) }),
      new PublicContentContextResolver(),
      { findActiveByFortuneDate: read },
      new TodayCachePolicy(),
    ),
  };
}
describe("public calendar summary", () => {
  it("provides each real day element and exposes a published future outfit inside the window", async () => {
    const { summary } = service();
    const result = await summary.read(calendarSummaryDates("2026-09-16", "2026-09-18")!);
    expect(
      result.body.days.map((d) => [d.dateLabel, d.dayElementLabel, d.contentAvailable]),
    ).toEqual([
      ["今天", "火", false],
      ["明天", "火", false],
      ["周五", "土", true],
    ]);
    expect(result.body.days[2]?.colorBasis).toEqual({
      mode: "manual",
      element: "wood",
      elementLabel: "木",
    });
    expect(result.body.days[2]?.dayElementLabel).toBe("土");
    expect(Object.keys(result.body.days[2]!).sort()).toEqual(
      [
        "colorBasis",
        "contentAvailable",
        "dateLabel",
        "dayElement",
        "dayElementLabel",
        "fortuneDate",
        "weekdayText",
      ].sort(),
    );
  });
  it("hides dates beyond the 30-day public window", async () => {
    const outside = service("2026-09-16T11:59:59.999+08:00");
    const result = await outside.summary.read(["2026-10-17"]);
    expect(result.body.days[0]).toMatchObject({
      contentAvailable: false,
      dayElementLabel: expect.any(String),
    });
    expect(result.body.days[0]?.colorBasis).toBeUndefined();
    expect(outside.read).not.toHaveBeenCalled();
  });
  it.each(["2026-09-16T18:00:00+08:00", "2026-09-16T23:00:00+08:00"])(
    "tomorrow remains tomorrow when homepage or fortune day advances: %s",
    async (at) => {
      const { summary } = service(at);
      const { body } = await summary.read(["2026-09-16", "2026-09-17"]);
      expect(body.publicContentContext.servedFortuneDate).toBe("2026-09-17");
      expect(body.days.map((d) => d.dateLabel)).toEqual(["今天", "明天"]);
    },
  );
  it("labels refresh at civil midnight and never cache past it", async () => {
    const before = await service("2026-09-16T23:59:59+08:00").summary.read(["2026-09-17"]);
    expect(before.cacheControl).toContain("s-maxage=1");
    const after = await service("2026-09-17T00:00:00+08:00").summary.read(["2026-09-17"]);
    expect(after.body.days[0]?.dateLabel).toBe("今天");
  });
  it("does not mark expired content available or call the content store for it", async () => {
    const { summary, read } = service();
    const { body } = await summary.read(["2026-01-01"]);
    expect(body.days[0]?.contentAvailable).toBe(false);
    expect(read).not.toHaveBeenCalled();
  });
  it("validates continuous ranges including leap years and the 42-day maximum", () => {
    expect(calendarSummaryDates("2026-02-29", "2026-03-01")).toBeNull();
    expect(calendarSummaryDates("2028-02-28", "2028-03-01")).toHaveLength(3);
    expect(calendarSummaryDates("2026-09-01", "2026-10-12")).toHaveLength(42);
    expect(calendarSummaryDates("2026-09-01", "2026-10-13")).toBeNull();
    expect(calendarSummaryDates(["2026-09-01"], "2026-09-30")).toBeNull();
  });
  it("returns a stable invalid-argument response instead of reading an unbounded range", async () => {
    const { summary, read } = service();
    const reply = { header: vi.fn(), status: vi.fn() };
    const result = await new CalendarSummaryController(summary).read(
      "2026-01-01",
      "2026-12-31",
      "calendar-test-request",
      reply,
    );
    expect(result).toMatchObject({ error: { code: "INVALID_ARGUMENT" } });
    expect(reply.status).toHaveBeenCalledWith(400);
    expect(read).not.toHaveBeenCalled();
  });
});
