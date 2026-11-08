import { describe, expect, it } from "vitest";

import {
  PUBLIC_DAILY_ALGORITHM_VERSION,
  PUBLIC_LUCKY_NUMBERS_ALGORITHM_VERSION,
  PUBLIC_LUCKY_ZODIAC_ALGORITHM_VERSION,
  calculatePublicDailyResult,
} from "./public-daily-fortune";

describe("calculatePublicDailyResult", () => {
  it("returns one date-level fortune, three deterministic numbers, and three zodiac candidates", () => {
    const first = calculatePublicDailyResult("2026-11-08");
    const second = calculatePublicDailyResult("2026-11-08");

    expect(first).toEqual(second);
    expect(first.fortune.algorithmVersion).toBe(PUBLIC_DAILY_ALGORITHM_VERSION);
    expect(first.fortune.title).toBe("稳中有进");
    expect(first.numbers.algorithmVersion).toBe(PUBLIC_LUCKY_NUMBERS_ALGORITHM_VERSION);
    expect(first.numbers.values).toHaveLength(3);
    expect(first.numbers.values).toEqual([5, 36, 46]);
    expect(new Set(first.numbers.values).size).toBe(3);
    expect(first.numbers.values.every((value) => value >= 1 && value <= 49)).toBe(true);
    expect(first.zodiacs.algorithmVersion).toBe(PUBLIC_LUCKY_ZODIAC_ALGORITHM_VERSION);
    expect(first.zodiacs.items.map((item) => item.name)).toEqual(["兔", "虎", "马"]);
    expect(first.zodiacs.items.map((item) => item.relation)).toEqual(["六合", "三合", "三合"]);
    expect(first.zodiacs.items.every((item) => item.iconKey.startsWith("zodiac-"))).toBe(true);
  });

  it("changes public values with the selected date while keeping the result date-scoped", () => {
    const result = calculatePublicDailyResult("2026-11-09");

    expect(result.date).toBe("2026-11-09");
    expect(result.zodiacs.items.map((item) => item.name)).toEqual(["虎", "兔", "羊"]);
    expect(result.zodiacs.items.map((item) => item.relation)).not.toContain("六冲");
  });

  it("rejects malformed dates instead of reading a device clock", () => {
    expect(() => calculatePublicDailyResult("2026-2-8")).toThrow(/YYYY-MM-DD/);
    expect(() => calculatePublicDailyResult("2026-02-30")).toThrow(/valid Gregorian/);
  });
});
