import { describe, expect, it, vi } from "vitest";
import { isOutfitSchema } from "@five/api-contract/outfit-library";

import { CalendarRuleEngine } from "../calendar/calendar-rule-engine";
import { CONTRACT_POSTER_TEMPLATE_VERSION } from "../poster/poster-template.values";
import { DeterministicDraftGenerator } from "./deterministic-draft.generator";
import { StructuredDailyContentGenerator } from "./structured-daily-content.generator";

describe("deterministic daily draft generation", () => {
  const women = { code: "adult_women", label: "成年女性" };
  const men = { code: "adult_men", label: "成年男性" };

  it("builds independent audience copy and globally unique identities from shared calendar facts", () => {
    const engine = vi.spyOn(CalendarRuleEngine.prototype, "evaluate");
    try {
      const generator = new DeterministicDraftGenerator();
      const legacy = generator.generate("2026-08-03");
      const calendarCalls = engine.mock.calls.length;
      engine.mockClear();
      const modules = generator.generate("2026-08-03", [men, women]);
      expect(engine.mock.calls).toHaveLength(calendarCalls);
      expect(modules.calendar_algorithm).toEqual(legacy.calendar_algorithm);
      expect(modules.audience_channels).toHaveLength(2);
      expect(isOutfitSchema("DraftModules", modules)).toBe(true);
      const formulas = modules.audience_channels!.flatMap((channel) => {
        expect(channel.copy_and_formula.outfitFormulas).toHaveLength(3);
        expect(channel.visual_and_rights).toMatchObject({ looks: [], assets: [] });
        for (const formula of channel.copy_and_formula.outfitFormulas) {
          expect(formula.audience).toEqual(channel.audience);
          expect(formula.title).toContain(channel.audience.label);
          expect(formula.formulaId).toContain(channel.audience.code);
          expect(formula.lookIds.every((id) => id.includes(channel.audience.code))).toBe(true);
        }
        return channel.copy_and_formula.outfitFormulas;
      });
      expect(new Set(formulas.map((formula) => formula.formulaId)).size).toBe(6);
      expect(new Set(formulas.flatMap((formula) => formula.lookIds)).size).toBe(6);
      expect(modules.copy_and_formula).toEqual(modules.audience_channels![1]!.copy_and_formula);
      expect(legacy).not.toHaveProperty("audience_channels");
      expect(legacy.copy_and_formula!.outfitFormulas[0]!.formulaId).toBe("formula-mono-01");
    } finally {
      engine.mockRestore();
    }
  });

  it.each([women, men])(
    "preserves a single explicit $code channel and deduplicates by code",
    (audience) => {
      const generator = new DeterministicDraftGenerator();
      const once = generator.generate("2026-08-03", [audience]);
      expect(
        generator.generate("2026-08-03", [audience, { ...audience, label: "重复项" }]),
      ).toEqual(once);
      expect(once.audience_channels).toHaveLength(1);
      expect(
        once.copy_and_formula!.outfitFormulas.every(
          (formula) => formula.audience.code === audience.code,
        ),
      ).toBe(true);
      expect(isOutfitSchema("DraftModules", once)).toBe(true);
    },
  );

  it("keeps the existing manual color-basis parameter when audiences are explicit", () => {
    const generator = new StructuredDailyContentGenerator();
    const decision = {
      mode: "manual",
      fortuneDate: "2026-08-03",
      element: "fire",
      originalElement: new CalendarRuleEngine().evaluate("2026-08-03").dayElement,
      decisionId: "basis-generator-test",
      actorId: "test-operator",
      reason: "本日配色调整",
      changedAt: "2026-08-02T10:00:00Z",
    } as const;
    const legacy = generator.generate("2026-08-03", decision);
    const channels = generator.generate("2026-08-03", decision, [women, men]);
    expect(channels.calendar_algorithm).toEqual(legacy.calendar_algorithm);
    expect(channels.calendar_algorithm!.colorBasis).toEqual(decision);
    expect(legacy.calendar_algorithm?.publicDaily?.fortune.title).toBe("明朗推进");
    expect(
      channels.audience_channels!.every((channel) =>
        channel.copy_and_formula.basis.steps.some((step) => step.includes("配色依据设为")),
      ),
    ).toBe(true);
  });

  it("keeps opaque identities valid and distinct for maximum-length internal audience codes", () => {
    const audiences = [
      { code: "a".repeat(64), label: "兼容频道一" },
      { code: "b".repeat(64), label: "兼容频道二" },
    ];
    const generator = new DeterministicDraftGenerator();
    const modules = generator.generate("2026-08-03", audiences);
    const formulas = modules.audience_channels!.flatMap(
      (channel) => channel.copy_and_formula.outfitFormulas,
    );
    const references = formulas.flatMap((formula) => [formula.formulaId, ...formula.lookIds]);
    expect(references.every((id) => isOutfitSchema("OpaqueId", id))).toBe(true);
    expect(new Set(references).size).toBe(12);
    expect(generator.generate("2026-08-03", audiences)).toEqual(modules);
    expect(isOutfitSchema("DraftModules", modules)).toBe(true);
  });

  it.each([
    { audiences: [] },
    { audiences: [{ code: "", label: "成年男性" }] },
    { audiences: [{ code: "adult_men", label: " " }] },
  ])("rejects invalid explicit audiences $audiences", ({ audiences }) => {
    expect(() => new DeterministicDraftGenerator().generate("2026-08-03", audiences)).toThrow();
  });

  it("fills calendar, five tiers, copy and outfit formulas without inventing image approval", () => {
    const modules = new DeterministicDraftGenerator().generate("2026-07-15");

    expect(modules.calendar_algorithm).toMatchObject({
      calendar: { ganzhiDay: "庚寅" },
      publicDaily: {
        fortune: { algorithmVersion: "public-daily-fortune-v1" },
        numbers: { algorithmVersion: "date-seed-sha256-v1-compatible", count: 3, pool: 49 },
        zodiacs: {
          algorithmVersion: "daily-zodiac-relations-v1",
          items: [
            { name: "猪", iconKey: "zodiac-猪" },
            { name: "马", iconKey: "zodiac-马" },
            { name: "狗", iconKey: "zodiac-狗" },
          ],
        },
      },
      tiers: [
        { rank: 1, tierCode: "da_ji" },
        { rank: 2, tierCode: "ci_ji" },
        { rank: 3, tierCode: "ping" },
        { rank: 4, tierCode: "jiao_cha" },
        { rank: 5, tierCode: "bu_li" },
      ],
    });
    expect(modules.copy_and_formula?.outfitFormulas).toHaveLength(3);
    expect(modules.copy_and_formula?.share.posterTemplateVersion).toBe(
      CONTRACT_POSTER_TEMPLATE_VERSION,
    );
    expect(modules.visual_and_rights).toBeNull();
    expect(modules.poster_consistency).toBeNull();
  });

  it("produces the structured production draft for the documented calendar day", () => {
    const modules = new DeterministicDraftGenerator().generate("2026-07-15");
    const serialized = JSON.stringify(modules);

    expect(serialized).not.toContain("demo-");
    expect(serialized).not.toContain("placehold.co");
    expect(serialized).not.toContain("FIVE DEMO");
    expect(modules.calendar_algorithm).toMatchObject({
      calendar: {
        branch: "寅",
        dayElement: "wood",
        dayElementLabel: "木",
        ganzhiDay: "庚寅",
        ganzhiMonth: "乙未",
        ganzhiYear: "丙午",
        lunarDateText: "六月初二",
        weekdayText: "星期三",
      },
      tiers: [
        { element: "fire", rank: 1, tierCode: "da_ji" },
        { element: "wood", rank: 2, tierCode: "ci_ji" },
        { element: "metal", rank: 3, tierCode: "ping" },
        { element: "water", rank: 4, tierCode: "jiao_cha" },
        { element: "earth", rank: 5, tierCode: "bu_li" },
      ],
    });

    const calendar = modules.calendar_algorithm;
    const copy = modules.copy_and_formula;
    expect(calendar).not.toBeNull();
    expect(copy).not.toBeNull();
    if (calendar === null || copy === null) return;

    expect(
      copy.outfitFormulas.map(({ formulaId, kind, lookIds }) => ({ formulaId, kind, lookIds })),
    ).toEqual([
      { formulaId: "formula-mono-01", kind: "mono", lookIds: ["look-alt-01"] },
      { formulaId: "formula-dual-01", kind: "dual", lookIds: ["look-alt-02"] },
      { formulaId: "formula-triple-01", kind: "triple", lookIds: ["look-main-01"] },
    ]);

    const colorsByTier = new Map(
      calendar.tiers.map((tier) => [
        tier.tierCode,
        new Set(tier.colors.map((color) => color.colorCode)),
      ]),
    );
    for (const formula of copy.outfitFormulas) {
      for (const slot of formula.slots) {
        expect(colorsByTier.has(slot.tierCode)).toBe(true);
        expect(
          slot.colorCodes.every((colorCode) => colorsByTier.get(slot.tierCode)?.has(colorCode)),
        ).toBe(true);
      }
    }
  });

  it.each([
    ["2026-08-09", "丙申", "乙卯"],
    ["2026-08-10", "丙申", "丙辰"],
    ["2026-09-10", "丁酉", "丁亥"],
  ])("includes year and month beside the existing day pillar for %s", (date, month, day) => {
    const modules = new DeterministicDraftGenerator().generate(date);

    expect(modules.calendar_algorithm?.calendar).toMatchObject({
      ganzhiDay: day,
      ganzhiMonth: month,
      ganzhiYear: "丙午",
    });
    expect(modules.calendar_algorithm?.calendarRuleVersion).toBe("fortune-date-23h-v1");
  });
});
