import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import type { components } from "./generated";
import { isContractSchema } from "./outfit-library";
import {
  isPublicDailyEditorial,
  isPublicDailyFieldOverride,
  PUBLIC_DAILY_EDITABLE_FIELDS,
  PUBLIC_DAILY_TEXT_FIELDS,
  PUBLIC_DAILY_ZODIACS,
} from "./public-daily-editorial";
const automatic: components["schemas"]["PublicDailySummary"] = JSON.parse(
  readFileSync(new URL("../../../docs/api/examples/public-daily.json", import.meta.url), "utf8"),
);
const override = {
  field: "fortune.title",
  value: "适度留白",
  reason: null,
  actorId: "test-operator",
  changedAt: "2026-11-10T06:00:00Z",
} as const;

describe("public daily editorial contract", () => {
  it("covers all dated editable projects without exposing identity or versions as text fields", () => {
    expect(new Set(PUBLIC_DAILY_EDITABLE_FIELDS).size).toBe(57);
    expect(PUBLIC_DAILY_TEXT_FIELDS).toHaveLength(51);
    expect(PUBLIC_DAILY_ZODIACS).toHaveLength(12);
    for (const field of PUBLIC_DAILY_EDITABLE_FIELDS)
      expect(isContractSchema("PublicDailyEditableField", field)).toBe(true);
    for (const field of [
      "fortune.algorithmVersion",
      "zodiacReadings.rat.name",
      "zodiacs.algorithmVersion",
      "calendar.dayElement",
    ])
      expect(isContractSchema("PublicDailyEditableField", field)).toBe(false);
  });
  it("accepts complete automatic baseline and server provenance while rejecting missing or duplicate edit targets", () => {
    const editorial = { fortuneDate: "2026-11-10", automatic, overrides: [override] };
    expect(isPublicDailyEditorial(editorial)).toBe(true);
    expect(isContractSchema("PublicDailyEditorial", editorial)).toBe(true);
    expect(
      isPublicDailyEditorial({
        ...editorial,
        overrides: [override, { ...override, value: "另一个值" }],
      }),
    ).toBe(false);
    const missing = structuredClone(automatic);
    delete missing.almanac;
    expect(isPublicDailyEditorial({ ...editorial, automatic: missing })).toBe(false);
    expect(isContractSchema("PublicDailyEditorial", { ...editorial, automatic: missing })).toBe(
      false,
    );
  });
  it.each([
    { kind: "set_public_daily_text", field: "fortune.title", value: " " },
    { kind: "set_public_daily_text", field: "fortune.title", value: "字".repeat(33) },
    { kind: "set_public_daily_text", field: "fortune.summary", value: "字".repeat(161) },
    { kind: "set_public_daily_text", field: "zodiacReadings.rat.action", value: "字".repeat(121) },
    { kind: "set_public_daily_text", field: "zodiacReadings.cat.action", value: "不应存在" },
    { kind: "correct_public_daily_numbers", values: [1, 1, 3], reason: "大师校正" },
    { kind: "correct_public_daily_numbers", values: [0, 1, 50], reason: "大师校正" },
    { kind: "correct_public_daily_zodiacs", names: ["鼠", "鼠", "牛"], reason: "大师校正" },
    {
      kind: "correct_public_daily_direction",
      field: "almanac.xiDirection",
      value: "东北",
      reason: " ",
    },
    {
      kind: "correct_public_daily_direction",
      field: "almanac.yi",
      value: "东北",
      reason: "大师校正",
    },
    {
      kind: "correct_public_daily_activities",
      field: "almanac.yi",
      values: ["无", "出行"],
      reason: "大师校正",
    },
    { kind: "regenerate_public_daily", fortuneDate: "2026-11-11" },
    { kind: "restore_public_daily_field", field: "fortune.title", actorId: "forged" },
  ])("rejects malformed commands before they reach the editor: %j", (value) =>
    expect(isContractSchema("PublicDailyEditCommand", value)).toBe(false),
  );
  it("marks unknown legacy provenance explicitly and does not accept fabricated attribution", () => {
    const legacy = {
      field: "numbers.values",
      value: [4, 6, 9],
      origin: "legacy_snapshot",
      actorId: null,
      changedAt: null,
      reason: null,
    };
    expect(isPublicDailyFieldOverride(legacy)).toBe(true);
    expect(isContractSchema("PublicDailyFieldOverride", legacy)).toBe(true);
    for (const bad of [
      { ...legacy, actorId: "forged" },
      { ...legacy, changedAt: "2026-11-10T06:00:00Z" },
      { ...legacy, reason: "伪造原因" },
      { ...legacy, origin: "operator" },
    ]) {
      expect(isPublicDailyFieldOverride(bad)).toBe(false);
      expect(isContractSchema("PublicDailyFieldOverride", bad)).toBe(false);
    }
  });

  it("checks override value and provenance agree with the target category", () => {
    expect(
      isPublicDailyFieldOverride({ ...override, field: "numbers.values", value: [1, 2, 3] }),
    ).toBe(false);
    expect(
      isPublicDailyFieldOverride({
        ...override,
        field: "numbers.values",
        value: [1, 2, 3],
        reason: "大师确认",
      }),
    ).toBe(true);
    expect(isPublicDailyFieldOverride({ ...override, reason: "计算校正" })).toBe(false);
  });
});
