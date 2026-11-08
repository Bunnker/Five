import { describe, expect, it } from "vitest";

import { RequestContextResolver } from "../request-context/request-context-resolver";
import { isPublicOutfitDate, PUBLIC_FUTURE_OUTFIT_DAYS } from "./public-outfit-visibility";

function contextAt(instant: string) {
  return new RequestContextResolver({ now: () => new Date(instant) }).resolve();
}

describe("public outfit visibility", () => {
  it("opens future dates through the 30-day inclusive boundary", () => {
    const context = contextAt("2026-09-16T11:59:59.999+08:00");
    expect(PUBLIC_FUTURE_OUTFIT_DAYS).toBe(30);
    expect(isPublicOutfitDate("2026-10-16", context)).toBe(true);
    expect(isPublicOutfitDate("2026-10-17", context)).toBe(false);
  });

  it("does not use a civil noon gate for future dates inside the window", () => {
    const context = contextAt("2026-09-16T00:00:01+08:00");
    expect(isPublicOutfitDate("2026-09-17", context)).toBe(true);
  });
});
