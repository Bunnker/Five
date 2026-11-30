import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import type { components } from "./generated";
import { isContractSchema } from "./outfit-library";
import { isPublicDailyAlmanac, isPublicDailySummary, isPublicZodiacReadings } from "./public-daily";
import { isDraftModuleUpdate } from "./runtime";

function fixture(): components["schemas"]["PublicDailySummary"] {
  const value: unknown = JSON.parse(
    readFileSync(new URL("../../../docs/api/examples/public-daily.json", import.meta.url), "utf8"),
  );
  if (!isPublicDailySummary(value)) throw new Error("Invalid public daily example");
  return value;
}

function v2Fixture(): components["schemas"]["PublicDailySummary"] {
  const value: unknown = JSON.parse(
    readFileSync(
      new URL("../../../docs/api/examples/public-daily-v2.json", import.meta.url),
      "utf8",
    ),
  );
  if (!isPublicDailySummary(value)) throw new Error("Invalid V2 public daily example");
  return value;
}

describe("public daily reading contract", () => {
  it("accepts the V2 example with complete same-generation zodiac readings and almanac", () => {
    const value = v2Fixture();
    expect(value.fortune.algorithmVersion).toBe("public-daily-fortune-v2");
    expect(value.zodiacReadings!.algorithmVersion).toBe("daily-zodiac-reading-v2");
    expect(isContractSchema("PublicDailySummary", value)).toBe(true);
    expect(isPublicDailySummary(value)).toBe(true);
    expect(isPublicZodiacReadings(value.zodiacReadings)).toBe(true);
    expect(isPublicDailyAlmanac(value.almanac)).toBe(true);
    expect(value.numbers.algorithmVersion).toBe("date-seed-sha256-v1-compatible");
    expect(value.zodiacs.algorithmVersion).toBe("daily-zodiac-relations-v1");
    expect(value.almanac!.algorithmVersion).toBe("daily-almanac-lunar177-sect1-v1");
  });

  it.each([
    "missing_readings",
    "missing_almanac",
    "old_readings",
    "old_fortune",
    "unknown_fortune",
    "unknown_readings",
    "internal_evidence",
  ] as const)(
    "rejects incomplete, mixed or nonpublic V2 data with both validators: %s",
    (change) => {
      const value = v2Fixture();
      if (change === "missing_readings") delete value.zodiacReadings;
      if (change === "missing_almanac") delete value.almanac;
      if (change === "old_readings")
        value.zodiacReadings!.algorithmVersion = "daily-zodiac-reading-v1";
      if (change === "old_fortune") value.fortune.algorithmVersion = "public-daily-fortune-v1";
      if (change === "unknown_fortune")
        Object.assign(value.fortune, { algorithmVersion: "public-daily-fortune-v3" });
      if (change === "unknown_readings")
        Object.assign(value.zodiacReadings!, { algorithmVersion: "daily-zodiac-reading-v3" });
      if (change === "internal_evidence")
        Object.assign(value, { conclusions: { policyVersion: "internal" } });
      expect(isContractSchema("PublicDailySummary", value)).toBe(false);
      expect(isPublicDailySummary(value)).toBe(false);
    },
  );

  it("retains the same V2 text bounds and all twelve unique zodiac identities", () => {
    const summary = v2Fixture();
    summary.fortune.summary = "甲".repeat(160);
    summary.zodiacReadings!.items[0]!.summary = "甲".repeat(240);
    expect(isContractSchema("PublicDailySummary", summary)).toBe(true);
    expect(isPublicDailySummary(summary)).toBe(true);
    summary.fortune.summary += "甲";
    expect(isContractSchema("PublicDailySummary", summary)).toBe(false);
    expect(isPublicDailySummary(summary)).toBe(false);
    const duplicate = v2Fixture();
    duplicate.zodiacReadings!.items[1] = structuredClone(duplicate.zodiacReadings!.items[0]!);
    expect(isContractSchema("PublicDailySummary", duplicate)).toBe(false);
    expect(isPublicDailySummary(duplicate)).toBe(false);
  });

  it("accepts the documented twelve-zodiac example and remains compatible with missing readings", () => {
    const current = fixture();
    expect(isContractSchema("PublicDailySummary", current)).toBe(true);
    expect(isPublicZodiacReadings(current.zodiacReadings)).toBe(true);
    expect(isPublicDailyAlmanac(current.almanac)).toBe(true);
    const legacy = fixture();
    delete legacy.zodiacReadings;
    delete legacy.almanac;
    expect(isContractSchema("PublicDailySummary", legacy)).toBe(true);
    expect(isPublicDailySummary(legacy)).toBe(true);
  });

  it.each([
    (value: components["schemas"]["PublicDailySummary"]) => value.zodiacReadings!.items.pop(),
    (value: components["schemas"]["PublicDailySummary"]) => {
      value.zodiacReadings!.items[0]!.name = "牛";
      value.zodiacReadings!.items[0]!.iconKey = "zodiac-牛";
    },
    (value: components["schemas"]["PublicDailySummary"]) => {
      value.zodiacReadings!.items[0]!.summary = "";
    },
    (value: components["schemas"]["PublicDailySummary"]) => {
      Object.assign(value.zodiacReadings!.items[0]!, { score: 99 });
    },
  ])("rejects missing, duplicate or invalid zodiac entries", (mutate) => {
    const value = fixture();
    mutate(value);
    expect(isContractSchema("PublicDailySummary", value)).toBe(false);
    expect(isPublicDailySummary(value)).toBe(false);
    expect(isPublicZodiacReadings(value.zodiacReadings)).toBe(false);
  });

  it("rejects every zodiac name and icon mismatch in both recommendations and readings", () => {
    const valid = fixture();
    const readings = valid.zodiacReadings!.items;
    for (const [index, entry] of readings.entries()) {
      const value = fixture();
      value.zodiacReadings!.items[index]!.iconKey =
        readings[(index + 1) % readings.length]!.iconKey;
      expect(isContractSchema("PublicDailySummary", value), entry.name).toBe(false);
      expect(isPublicDailySummary(value), entry.name).toBe(false);
      expect(isPublicZodiacReadings(value.zodiacReadings), entry.name).toBe(false);
    }
    for (const [index, entry] of valid.zodiacs.items.entries()) {
      const value = fixture();
      value.zodiacs.items[index]!.iconKey = readings.find(
        (reading) => reading.name !== entry.name,
      )!.iconKey;
      expect(isContractSchema("PublicDailySummary", value), entry.name).toBe(false);
      expect(isPublicDailySummary(value), entry.name).toBe(false);
    }
  });

  it.each(["title", "summary", "action", "disclaimer"] as const)(
    "rejects whitespace-only fortune %s with the schema and lightweight guard",
    (field) => {
      const value = fixture();
      value.fortune[field] = " \t\n\r\u00a0\u3000\ufeff";
      expect(isContractSchema("PublicDailySummary", value)).toBe(false);
      expect(isPublicDailySummary(value)).toBe(false);
    },
  );

  it.each(["headline", "summary", "action", "reminder"] as const)(
    "rejects whitespace-only reading %s with the schema and lightweight guards",
    (field) => {
      const value = fixture();
      value.zodiacReadings!.items[0]![field] = " \t\n\r\u00a0\u3000\ufeff";
      expect(isContractSchema("PublicDailySummary", value)).toBe(false);
      expect(isPublicDailySummary(value)).toBe(false);
      expect(isPublicZodiacReadings(value.zodiacReadings)).toBe(false);
    },
  );

  it("uses Unicode characters for maxLength, matching JSON Schema rather than UTF-16 units", () => {
    const value = fixture();
    value.fortune.title = "𠮷".repeat(32);
    value.zodiacReadings!.items[0]!.headline = "𠮷".repeat(32);
    expect(isContractSchema("PublicDailySummary", value)).toBe(true);
    expect(isPublicDailySummary(value)).toBe(true);
    expect(isPublicZodiacReadings(value.zodiacReadings)).toBe(true);
    value.zodiacReadings!.items[0]!.headline += "𠮷";
    expect(isContractSchema("PublicDailySummary", value)).toBe(false);
    expect(isPublicDailySummary(value)).toBe(false);
    expect(isPublicZodiacReadings(value.zodiacReadings)).toBe(false);
  });

  it("checks public daily data when accepting a calendar draft module", () => {
    const module = {
      algorithmVersion: "calendar-v1",
      calendarDataVersion: "data-v1",
      calendarRuleVersion: "rule-v1",
      calendar: {
        branch: "戌",
        dayElement: "earth",
        dayElementLabel: "土",
        ganzhiDay: "丙戌",
        lunarDateText: "九月三十",
        weekdayText: "星期日",
      },
      tiers: [
        ["da_ji", "大吉", "今日优先", "primary", "metal", "金"],
        ["ci_ji", "次吉", "稳妥选择", "primary", "earth", "土"],
        ["ping", "平", "日常可穿", "primary", "wood", "木"],
        ["jiao_cha", "较差", "注意", "attention", "fire", "火"],
        ["bu_li", "不利", "注意", "attention", "water", "水"],
      ].map(
        ([tierCode, algorithmLabel, displayLabel, displaySection, element, elementLabel], i) => ({
          rank: i + 1,
          tierCode,
          algorithmLabel,
          displayLabel,
          displaySection,
          element,
          elementLabel,
          colors: [{ colorCode: "white", name: "白色" }],
          relationText: "公共五行关系",
          explanation: "今日配色参考",
        }),
      ),
      publicDaily: fixture(),
    };
    expect(isDraftModuleUpdate("calendar_algorithm", module)).toBe(true);
    module.publicDaily.zodiacReadings!.items.pop();
    expect(isDraftModuleUpdate("calendar_algorithm", module)).toBe(false);
  });
});

describe("public daily almanac contract", () => {
  it.each([
    { algorithmVersion: "daily-almanac-future" },
    { xiDirection: "北方" },
    { caiDirection: "" },
    { xiDirection: null },
    { yi: [] },
    { ji: [] },
    { yi: ["嫁娶", "嫁娶"] },
    { ji: ["无", "安床"] },
    { yi: [" \t\n\r\u00a0\u3000\ufeff"] },
    { ji: ["𠮷".repeat(17)] },
    { yi: Array.from({ length: 41 }, (_, index) => `事项${index}`) },
    { yi: [17] },
    { internalReason: "not public" },
  ])("rejects invalid almanac fields consistently: %j", (fields) => {
    const value = fixture();
    const invalid = { ...value.almanac, ...fields };
    expect(isPublicDailyAlmanac(invalid)).toBe(false);
    expect(isContractSchema("PublicDailyAlmanac", invalid)).toBe(false);
    expect(isPublicDailySummary({ ...value, almanac: invalid })).toBe(false);
    expect(isContractSchema("PublicDailySummary", { ...value, almanac: invalid })).toBe(false);
  });

  it.each([null, {}, [], "无", 0])("rejects a malformed almanac object %j", (almanac) => {
    expect(isPublicDailyAlmanac(almanac)).toBe(false);
    expect(isContractSchema("PublicDailyAlmanac", almanac)).toBe(false);
    expect(isPublicDailySummary({ ...fixture(), almanac })).toBe(false);
    expect(isContractSchema("PublicDailySummary", { ...fixture(), almanac })).toBe(false);
  });

  it.each(["algorithmVersion", "xiDirection", "caiDirection", "yi", "ji"])(
    "requires almanac %s whenever the optional object is present",
    (field) => {
      const almanac: Record<string, unknown> = { ...fixture().almanac };
      delete almanac[field];
      expect(isPublicDailyAlmanac(almanac)).toBe(false);
      expect(isContractSchema("PublicDailyAlmanac", almanac)).toBe(false);
    },
  );

  it("accepts the eight directions, full safe list bound, Unicode lengths and a single 无", () => {
    const value = fixture().almanac!;
    value.yi = Array.from({ length: 40 }, (_, index) => `事项${index}`);
    value.yi[0] = "𠮷".repeat(16);
    value.ji = ["无"];
    const directions = ["正北", "东北", "正东", "东南", "正南", "西南", "正西", "西北"] as const;
    for (const direction of directions) {
      value.xiDirection = direction;
      value.caiDirection = direction;
      expect(isPublicDailyAlmanac(value)).toBe(true);
      expect(isContractSchema("PublicDailyAlmanac", value)).toBe(true);
    }
  });
});
