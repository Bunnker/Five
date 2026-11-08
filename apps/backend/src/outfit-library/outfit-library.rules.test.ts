import { readFileSync } from "node:fs";
import { resolve } from "node:path";

import { describe, expect, it } from "vitest";

import {
  inspectImageClassification,
  inspectOutfitTemplate,
  outfitPlanSignature,
  planDateReasons,
} from "./outfit-library.rules";
import { OUTFIT_TEMPLATE_SEEDS } from "./outfit-library.seeds";
import { isOutfitSchema } from "./outfit-library.validation";

const fixtures = JSON.parse(
  readFileSync(resolve(process.cwd(), "../../docs/api/examples/outfit-library.json"), "utf8"),
) as Record<string, { example: { value: unknown } }>;
function plan() {
  const value = structuredClone(fixtures.plan?.example.value);
  if (!isOutfitSchema("OutfitPlan", value)) throw new Error("Invalid plan fixture");
  return value.definition;
}
function profile() {
  const value = structuredClone(fixtures.profileSave?.example.value);
  if (!isOutfitSchema("SaveOutfitImageProfileRequest", value))
    throw new Error("Invalid profile fixture");
  return value.definition;
}

describe("outfit library semantic rules", () => {
  it("provides twenty complete, distinct editable template seeds", () => {
    expect(OUTFIT_TEMPLATE_SEEDS).toHaveLength(20);
    expect(new Set(OUTFIT_TEMPLATE_SEEDS.map((seed) => seed.code)).size).toBe(20);
    for (const seed of OUTFIT_TEMPLATE_SEEDS) {
      expect(isOutfitSchema("OutfitTemplateDefinition", seed.definition)).toBe(true);
      expect(inspectOutfitTemplate(seed.definition)).toBeNull();
    }
  });

  it("recognizes the same physical plan regardless of copy or input order, but distinguishes swapped garment colors", () => {
    const first = plan();
    const reordered = structuredClone(first);
    reordered.name = "另一种介绍方式";
    reordered.tip = "新的文字说明";
    reordered.parts.reverse();
    expect(outfitPlanSignature(reordered)).toBe(outfitPlanSignature(first));
    const swapped = structuredClone(first);
    swapped.parts[0]!.colors[0]!.colorCode = "white";
    swapped.parts[1]!.colors[0]!.colorCode = "black";
    expect(outfitPlanSignature(swapped)).not.toBe(outfitPlanSignature(first));
  });

  it("checks a concrete plan against the target date instead of permanently tagging it auspicious", () => {
    expect(planDateReasons(plan(), "2026-09-08", "required_alternative")).toEqual([]);
    expect(planDateReasons(plan(), "2026-09-09", "required_alternative")).toContain(
      "color_mismatch",
    );
  });

  it("allows another all-great-color style in the alternative slot but rejects neutral and unfavorable colors", () => {
    const alternative = plan();
    alternative.formulaKind = "mono";
    for (const part of alternative.parts)
      for (const color of part.colors) color.colorCode = "black";
    expect(planDateReasons(alternative, "2026-09-08", "required_alternative")).toEqual([]);
    alternative.parts[1]!.colors[0]!.colorCode = "red";
    expect(planDateReasons(alternative, "2026-09-08", "required_alternative")).toContain(
      "color_mismatch",
    );
  });

  it("classifies an actual detail subset without inventing unseen garments", () => {
    const detail = profile();
    detail.composition = "detail";
    detail.parts = [detail.parts[0]!];
    expect(inspectImageClassification(detail, [plan()])).toBeNull();
    detail.composition = "full_body";
    expect(inspectImageClassification(detail, [plan()])).not.toBeNull();
    detail.composition = "detail";
    detail.parts[0]!.colors[0]!.colorCode = "white";
    expect(inspectImageClassification(detail, [plan()])).not.toBeNull();
  });
});
