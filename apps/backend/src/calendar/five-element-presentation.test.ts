import { describe, expect, it } from "vitest";
import { createFiveElementTiers } from "./five-element-presentation";
import type { FiveElement } from "./five-element-relations";

describe("five-element color rules", () => {
  it.each<{ basis: FiveElement; expected: FiveElement[] }>([
    { basis: "wood", expected: ["fire", "wood", "metal", "water", "earth"] },
    { basis: "fire", expected: ["earth", "fire", "water", "wood", "metal"] },
    { basis: "earth", expected: ["metal", "earth", "wood", "fire", "water"] },
    { basis: "metal", expected: ["water", "metal", "fire", "earth", "wood"] },
    { basis: "water", expected: ["wood", "water", "earth", "metal", "fire"] },
  ])("resolves all five public tiers for $basis without a date", ({ basis, expected }) => {
    const tiers = createFiveElementTiers(basis);
    expect(tiers.map((tier) => tier.element)).toEqual(expected);
    expect(tiers.map((tier) => tier.algorithmLabel)).toEqual([
      "大吉",
      "次吉",
      "平",
      "较差",
      "不利",
    ]);
    expect(tiers.map((tier) => tier.rank)).toEqual([1, 2, 3, 4, 5]);
    expect(tiers.every((tier) => tier.colors.length > 0 && tier.explanation.length > 0)).toBe(true);
  });

  it("keeps the existing complete color vocabulary, including dark green under water", () => {
    const metal = createFiveElementTiers("metal");
    expect(metal[0]!.colors.map((color) => color.colorCode)).toEqual([
      "black",
      "navy",
      "royal_blue",
      "dark_green",
      "dark_gray_family",
    ]);
    expect(createFiveElementTiers("water")[0]!.colors.map((color) => color.colorCode)).toEqual([
      "green",
      "cyan",
      "emerald",
      "lake_blue",
      "light_green_family",
    ]);
  });

  it("returns independent results so one edited draft cannot change later calculations", () => {
    const first = createFiveElementTiers("wood");
    first[0]!.colors[0]!.name = "当前草稿的修改";
    first[0]!.explanation = "当前草稿说明";
    const next = createFiveElementTiers("wood");
    expect(next[0]!.colors[0]!.name).toBe("红色");
    expect(next[0]!.explanation).toContain("木生火");
  });
});
