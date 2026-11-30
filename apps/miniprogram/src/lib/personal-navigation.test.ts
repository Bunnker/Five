import { describe, expect, it } from "vitest";
import { personalEntry, personalPageUrl } from "./personal-navigation";
describe("Personal navigation keeps the selected public content", () => {
  it.each(["all", "women", "men"] as const)(
    "keeps date/version/look and %s through personal pages",
    (audience) => {
      const input = {
        fortuneDate: "2026-09-17",
        expectedContentVersion: "version-a",
        lookId: "look/a",
        audience,
      };
      for (const target of [
        "mine",
        "favorites",
        "settings",
        "profile",
        "feedback",
        "support",
      ] as const) {
        const url = personalPageUrl(target, input, target === "support" ? "help" : undefined);
        const parsed = new URL(url, "https://local.test");
        expect(personalEntry(Object.fromEntries(parsed.searchParams))).toMatchObject(input);
      }
    },
  );
  it("home preserves selected date but does not turn into a detail request", () => {
    const p = new URL(
      personalPageUrl(
        "today",
        { fortuneDate: "2026-09-17", lookId: "look", audience: "men" },
        "calendar",
      ),
      "https://local.test",
    );
    expect(p.searchParams.get("fortuneDate")).toBe("2026-09-17");
    expect(p.searchParams.get("lookId")).toBeNull();
    expect(p.searchParams.get("section")).toBe("calendar");
    expect(p.searchParams.get("audience")).toBe("men");
  });
  it("home restores account preference after an internally opened look", () => {
    const entry = {
      fortuneDate: "2026-09-17",
      lookId: "look",
      audience: "men",
      followAccountAudience: true,
    } as const;
    const feedback = new URL(personalPageUrl("feedback", entry), "https://local.test");
    expect(personalEntry(Object.fromEntries(feedback.searchParams))).toMatchObject(entry);
    expect(personalPageUrl("today", entry)).toBe("/pages/today/index?fortuneDate=2026-09-17");
  });
  it("handles direct entry without a selected date", () => {
    expect(personalPageUrl("mine", personalEntry())).toBe("/pages/mine/index");
  });
});
