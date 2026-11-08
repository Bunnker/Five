import { describe, expect, it } from "vitest";

import { resolveGanzhiYearMonth } from "./ganzhi-year-month";

describe("date-level ganzhi year and month", () => {
  // 固定期望来自 lunar-javascript 1.7.7；年以立春当日、月以节令当日切换。
  it.each([
    ["2026-08-09", "丙午", "丙申"],
    ["2026-08-10", "丙午", "丙申"],
    ["2026-09-08", "丙午", "丁酉"],
    ["2026-09-10", "丙午", "丁酉"],
    ["2026-02-03", "乙巳", "己丑"],
    ["2026-02-04", "丙午", "庚寅"],
    ["2026-02-05", "丙午", "庚寅"],
    ["2026-02-16", "丙午", "庚寅"],
    ["2026-02-17", "丙午", "庚寅"],
    ["2026-09-06", "丙午", "丙申"],
    ["2026-09-07", "丙午", "丁酉"],
    ["2024-02-29", "甲辰", "丙寅"],
  ])("resolves %s without request-time or lunar-new-year switching", (date, year, month) => {
    expect(resolveGanzhiYearMonth(date)).toEqual({
      ganzhiYear: year,
      ganzhiMonth: month,
    });
  });

  it.each([
    "",
    "2026-8-09",
    "2026-08-9",
    "2026-08-09\n",
    "2026-08-09 ",
    "2026-08-09T23:00:00+08:00",
    "0000-01-01",
    "2026-00-01",
    "2026-13-01",
    "2026-08-00",
    "2026-08-32",
    "2026-04-31",
    "2026-02-29",
    "1900-02-29",
  ])("rejects invalid dates instead of allowing rollover: %j", (date) => {
    expect(() => resolveGanzhiYearMonth(date)).toThrow(RangeError);
  });
});
