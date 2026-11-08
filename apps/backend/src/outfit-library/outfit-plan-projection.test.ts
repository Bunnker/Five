import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import type { components } from "@five/api-contract";
import { StructuredDailyContentGenerator } from "../content-production/structured-daily-content.generator";
import { prepareImmediatePublicationModules } from "../content-lifecycle/immediate-publication-modules";
import {
  outfitPlanItems,
  inspectOutfitProjection,
  projectOutfitFormula,
  projectSelectedOutfit,
} from "./outfit-plan-projection";
import { isOutfitSchema } from "./outfit-library.validation";

function plan() {
  const examples = JSON.parse(
    readFileSync(resolve(process.cwd(), "../../docs/api/examples/outfit-library.json"), "utf8"),
  ) as Record<string, { example: { value: unknown } }>;
  const value = examples.plan?.example.value;
  if (!isOutfitSchema("OutfitPlan", value)) throw new Error("Missing projection fixture");
  return structuredClone(value.definition);
}

describe("concrete outfit public projection", () => {
  it("preserves every patterned garment color and the associated wearing instructions", () => {
    const definition = plan();
    definition.parts[0]!.itemName = "双色条纹衬衫";
    definition.parts[0]!.colors.push({ colorCode: "white", role: "accent" });
    const items = outfitPlanItems(definition);
    expect(items.map((item) => item.colorCode)).toEqual(["black", "white", "white"]);
    expect(items[0]!.description).toContain("双色条纹衬衫的黑色部分");
    expect(items[1]!.description).toContain("双色条纹衬衫的白色部分");
    expect(items[1]!.description).toContain(definition.parts[0]!.wearingMethod);
    expect(inspectOutfitProjection(definition)).toBeNull();
    const formula = projectOutfitFormula(definition, "2026-09-08", "public-formula", "public-look");
    expect(
      formula.slots.map((slot) => ({
        role: slot.role,
        tier: slot.tierCode,
        colors: slot.colorCodes,
      })),
    ).toEqual([
      { role: "primary", tier: "da_ji", colors: ["black"] },
      { role: "secondary", tier: "ci_ji", colors: ["white"] },
    ]);
    expect(formula.slots[1]!.garmentParts).toEqual(["上衣", "下装"]);
    expect(isOutfitSchema("OutfitFormula", formula)).toBe(true);
  });
  it("rejects unrepresentable text rather than truncating the actual garment instructions", () => {
    const definition = plan();
    definition.parts[0]!.wearingMethod = "说明".repeat(90);
    expect(inspectOutfitProjection(definition)).toContain("不会自动截断");
    expect(outfitPlanItems(definition)[0]!.description).toContain(
      definition.parts[0]!.wearingMethod,
    );
  });
  it("does not expose internal plan IDs and uses purpose and tip from the selected definition", () => {
    const definition = plan();
    const formula = projectOutfitFormula(definition, "2026-09-08", "public-formula", "public-look");
    expect(formula.disclaimer).toBe(`${definition.purpose}。${definition.tip}`);
    expect(formula.lookIds).toEqual(["public-look"]);
    expect(formula).not.toHaveProperty("planVersion");
    definition.purpose = "目的".repeat(100);
    definition.tip = "要点".repeat(100);
    expect(inspectOutfitProjection(definition)).toContain("300 字");
  });
  it("preserves another look's shared formula while replacing the chosen look", () => {
    const assets: components["schemas"]["AdminImageAsset"][] = ["a", "b"].map((id) => ({
      assetId: id,
      fileUrl: `https://five.example/${id}.png`,
      width: 800,
      height: 1000,
      mediaType: "image/png",
      altText: "搭配测试",
      sha256: id.repeat(64),
      sourceType: "licensed",
      generationMethod: "owned_upload",
      declaredModel: null,
      promptVersion: null,
      generatedAt: null,
      reproductionReference: null,
      sourceMaterialReferences: ["test-source"],
      rightsRecordIds: ["test-rights"],
      reviewStatus: "pending",
      rightsStatus: "pending",
      aiLabelStatus: "not_applicable",
      manualReview: null,
    }));
    const modules = prepareImmediatePublicationModules(
      new StructuredDailyContentGenerator().generate("2026-09-08"),
      assets.map((asset, index) => ({
        asset,
        draftId: "test-draft",
        fortuneDate: "2026-09-08",
        imageSlot: index === 0 ? "required_primary" : "required_alternative",
        reviewLocked: false,
        selectedForSlot: true,
        selectionSource: "manual_selection",
        storageKey: `${asset.sha256.slice(0, 2)}/${asset.sha256}.png`,
        uploadedAt: "2026-09-08T00:00:00Z",
      })),
    );
    if (modules === null || modules.copy_and_formula === null || modules.visual_and_rights === null)
      throw new Error("Incomplete projection fixture");
    const formula = modules.copy_and_formula.outfitFormulas.find((item) => item.kind === "dual")!;
    formula.formulaId = "formula-library-required_alternative";
    formula.lookIds = modules.visual_and_rights.looks.map((look) => look.lookId);
    for (const look of modules.visual_and_rights.looks) look.formulaId = formula.formulaId;
    const original = structuredClone(formula);
    const other = modules.visual_and_rights.looks.find(
      (look) => look.imageSlot === "required_primary",
    )!;
    const projected = projectSelectedOutfit({
      modules,
      plan: plan(),
      fortuneDate: "2026-09-08",
      imageSlot: "required_alternative",
      asset: assets[1]!,
      fallbackAssetId: assets[0]!.assetId,
    });
    expect(projected.kind).toBe("ready");
    if (projected.kind !== "ready") throw new Error(projected.message);
    expect(
      projected.modules.copy_and_formula?.outfitFormulas.find(
        (item) => item.formulaId === original.formulaId,
      ),
    ).toEqual({ ...original, lookIds: [other.lookId] });
    expect(
      projected.modules.visual_and_rights?.looks.find(
        (look) => look.imageSlot === "required_primary",
      ),
    ).toEqual(other);
    expect(
      projected.modules.visual_and_rights?.looks.find(
        (look) => look.imageSlot === "required_alternative",
      )?.formulaId,
    ).not.toBe(original.formulaId);
  });
});
