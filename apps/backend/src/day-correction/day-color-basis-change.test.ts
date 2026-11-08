import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { isDayColorBasisDecision, isDraftModuleUpdate } from "@five/api-contract/runtime";
import { isOutfitSchema as isAdminContentSchema } from "@five/api-contract/outfit-library";
import {
  publicColorBasis,
  resolveDayColorBasis,
  type DayColorBasisDecision,
} from "../calendar/day-color-basis";
import { CalendarRuleEngine } from "../calendar/calendar-rule-engine";
import { StructuredDailyContentGenerator } from "../content-production/structured-daily-content.generator";
import { prepareDayColorBasisChange } from "./day-color-basis-change";

const date = "2026-09-08";
function decision(
  element: DayColorBasisDecision["element"],
  mode: DayColorBasisDecision["mode"] = "manual",
): DayColorBasisDecision {
  return {
    decisionId: "basis-decision-test",
    fortuneDate: date,
    mode,
    element,
    originalElement: "metal",
    actorId: "test-operator",
    reason: "本日配色调整",
    changedAt: "2026-09-08T06:00:00Z",
  };
}
function plan() {
  const examples = JSON.parse(
    readFileSync(resolve(process.cwd(), "../../docs/api/examples/outfit-library.json"), "utf8"),
  ) as Record<string, { example: { value: unknown } }>;
  const entry = examples.plan?.example.value;
  if (!isAdminContentSchema("OutfitPlan", entry)) throw new Error("Invalid plan fixture");
  return entry.definition;
}

describe("date-scoped color basis change", () => {
  it.each(["wood", "fire", "earth", "metal", "water"] as const)(
    "derives all five tiers for %s while preserving the original calendar",
    (element) => {
      const generator = new StructuredDailyContentGenerator();
      const original = generator.generate(date);
      const changed = generator.generate(date, decision(element));
      expect(changed.calendar_algorithm?.calendar).toEqual(original.calendar_algorithm?.calendar);
      expect(changed.calendar_algorithm?.calendar.dayElement).toBe("metal");
      expect(changed.calendar_algorithm?.tiers.map((tier) => tier.element)).toEqual(
        resolveDayColorBasis(date, decision(element))?.tiers.map((tier) => tier.element),
      );
      expect(isDraftModuleUpdate("calendar_algorithm", changed.calendar_algorithm)).toBe(true);
      expect(isAdminContentSchema("DraftModules", changed)).toBe(true);
      expect(changed.copy_and_formula?.share.copyText).toContain("本日人工配色依据");
      expect(changed.copy_and_formula?.share.copyText).not.toContain("test-operator");
      expect(new CalendarRuleEngine().evaluate(date).dayElement).toBe("metal");
    },
  );

  it("rejects cross-date, false original values and an automatic decision using another element", () => {
    expect(resolveDayColorBasis("2026-09-09", decision("wood"))).toBeNull();
    expect(
      resolveDayColorBasis(date, { ...decision("wood"), originalElement: "water" }),
    ).toBeNull();
    expect(isDayColorBasisDecision(decision("wood", "automatic"))).toBe(false);
    expect(resolveDayColorBasis(date, decision("wood", "automatic"))).toBeNull();
  });

  it("invalidates old black/white outfits for a wood basis without recoloring their garments", () => {
    const modules = new StructuredDailyContentGenerator().generate(date);
    modules.copy_and_formula!.basis.disclaimer = "保留这条人工免责声明";
    const old = structuredClone(modules);
    const outfit = plan();
    const colors = structuredClone(outfit.parts);
    const result = prepareDayColorBasisChange({
      fortuneDate: date,
      modules,
      decision: decision("wood"),
      selections: [{ imageSlot: "required_alternative", plan: outfit, profile: null }],
    });
    expect(result.kind).toBe("ready");
    if (result.kind !== "ready") return;
    expect(result.invalidatedImageSlots).toEqual(["required_alternative"]);
    expect(result.modules.visual_and_rights).toBeNull();
    expect(result.modules.poster_consistency).toBeNull();
    expect(result.modules.copy_and_formula?.basis.disclaimer).toBe("保留这条人工免责声明");
    expect(outfit.parts).toEqual(colors);
    expect(modules).toEqual(old);
    result.modules.calendar_algorithm!.calendar.dayElementLabel = "木";
    expect(modules.calendar_algorithm!.calendar.dayElementLabel).toBe("金");
  });

  it("records manual choice of the same element while retaining the operator's outfit and tier edits", () => {
    const modules = new StructuredDailyContentGenerator().generate(date);
    modules.calendar_algorithm!.tiers[0]!.explanation = "保留相同配色的说明";
    modules.copy_and_formula!.outfitFormulas[0]!.title = "我的通勤方案";
    const result = prepareDayColorBasisChange({
      fortuneDate: date,
      modules,
      decision: decision("metal"),
      selections: [{ imageSlot: "required_alternative", plan: plan(), profile: null }],
    });
    if (result.kind !== "ready") throw new Error("Change failed");
    expect(result.invalidatedImageSlots).toEqual([]);
    expect(result.modules.calendar_algorithm!.colorBasis?.mode).toBe("manual");
    expect(result.modules.calendar_algorithm!.tiers[0]!.explanation).toBe("保留相同配色的说明");
    expect(result.modules.copy_and_formula!.outfitFormulas[0]!.title).toBe("我的通勤方案");
  });

  it("restores the original automatic palette through a new recorded decision", () => {
    const generator = new StructuredDailyContentGenerator();
    const automatic = generator.generate(date);
    const modules = generator.generate(date, decision("wood"));
    const restored = decision("metal", "automatic");
    restored.decisionId = "basis-restored-test";
    const result = prepareDayColorBasisChange({
      fortuneDate: date,
      modules,
      decision: restored,
      selections: [],
    });
    if (result.kind !== "ready") throw new Error("Change failed");
    expect(result.modules.calendar_algorithm?.tiers).toEqual(automatic.calendar_algorithm?.tiers);
    expect(result.modules.calendar_algorithm?.colorBasis).toEqual(restored);
    expect(modules.calendar_algorithm?.colorBasis?.element).toBe("wood");
    expect(result.modules.copy_and_formula?.share.copyText).not.toContain("人工配色");
  });

  it("allows only the two specified input shapes and removes operation records from the public value", () => {
    expect(
      isAdminContentSchema("SetDayColorBasisRequest", {
        mode: "manual",
        element: "wood",
        reason: "调整",
      }),
    ).toBe(true);
    expect(
      isAdminContentSchema("SetDayColorBasisRequest", { mode: "automatic", reason: "恢复" }),
    ).toBe(true);
    for (const invalid of [
      { mode: "manual", reason: "缺元素" },
      { mode: "automatic", element: "wood", reason: "伪造自动" },
      { mode: "manual", element: "木", reason: "非法枚举" },
      { mode: "manual", element: "wood", reason: " " },
      { mode: "manual", element: "wood", reason: "调整", actorId: "forged" },
    ])
      expect(isAdminContentSchema("SetDayColorBasisRequest", invalid)).toBe(false);
    expect(publicColorBasis(decision("wood"))).toEqual({
      mode: "manual",
      element: "wood",
      elementLabel: "木",
    });
  });
});
