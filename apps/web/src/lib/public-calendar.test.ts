import { describe, expect, it } from "vitest";

import { calendarForwardDays, PUBLIC_FUTURE_OUTFIT_DAYS } from "./public-calendar";

describe("public calendar navigation", () => {
  it("builds the current date plus the future 30-day outfit window", () => {
    const dates = calendarForwardDays("2026-10-19", PUBLIC_FUTURE_OUTFIT_DAYS);
    expect(dates).toHaveLength(31);
    expect(dates[0]).toBe("2026-10-19");
    expect(dates.at(-1)).toBe("2026-11-18");
  });

  it("returns no range for invalid or negative inputs", () => {
    expect(calendarForwardDays("2026-02-30", PUBLIC_FUTURE_OUTFIT_DAYS)).toEqual([]);
    expect(calendarForwardDays("2026-10-19", -1)).toEqual([]);
  });
});
