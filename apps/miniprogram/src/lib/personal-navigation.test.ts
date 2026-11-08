import { describe, expect, it } from "vitest";
import { personalEntry, personalPageUrl } from "./personal-navigation";
describe("Personal navigation keeps the selected public content", () => {
  it("keeps date/version/look when moving through mine, help and feedback", () => {
    const input = {
      fortuneDate: "2026-09-17",
      expectedContentVersion: "version-a",
      lookId: "look/a",
    };
    for (const target of ["mine", "settings", "profile", "feedback", "support"] as const) {
      const url = personalPageUrl(target, input, target === "support" ? "help" : undefined);
      const parsed = new URL(url, "https://local.test");
      expect(personalEntry(Object.fromEntries(parsed.searchParams))).toMatchObject(input);
    }
  });
  it("home preserves selected date but does not turn into a detail request", () => {
    const p = new URL(
      personalPageUrl("today", { fortuneDate: "2026-09-17", lookId: "look" }, "calendar"),
      "https://local.test",
    );
    expect(p.searchParams.get("fortuneDate")).toBe("2026-09-17");
    expect(p.searchParams.get("lookId")).toBeNull();
    expect(p.searchParams.get("section")).toBe("calendar");
  });
  it("handles direct entry without a selected date", () => {
    expect(personalPageUrl("mine", personalEntry())).toBe("/pages/mine/index");
  });
});
