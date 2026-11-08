import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import type { PoolClient } from "pg";
import { describe, expect, it, vi } from "vitest";
import type { components } from "@five/api-contract";

import { StructuredDailyContentGenerator } from "../content-production/structured-daily-content.generator";
import { projectReadyOutfits } from "./postgres-outfit-generation-completion";
import { outfitSlotSnapshot } from "./outfit-slot-snapshot";
import { projectSelectedOutfit } from "./outfit-plan-projection";
import { isOutfitSchema } from "./outfit-library.validation";

const audiences = [
  { code: "adult_women", label: "成年女性" },
  { code: "adult_men", label: "成年男性" },
] as const;
const fortuneDate = "2026-09-08";
const slots = ["required_primary", "required_alternative"] as const;

function fixture() {
  const modules = new StructuredDailyContentGenerator().generate(fortuneDate, undefined, audiences);
  const examples = JSON.parse(
    readFileSync(resolve(process.cwd(), "../../docs/api/examples/outfit-library.json"), "utf8"),
  ) as Record<string, { example: { value: unknown } }>;
  const example = examples.plan?.example.value;
  if (!isOutfitSchema("OutfitPlan", example)) throw new Error("Invalid plan fixture");
  const assets = audiences.flatMap((audience) =>
    slots.map((image_slot) => {
      const assetId = `${audience.code}-${image_slot}`;
      const sha256 = createHash("sha256").update(assetId).digest("hex");
      const asset: components["schemas"]["AdminImageAsset"] = {
        assetId,
        sha256,
        altText: audience.label,
        fileUrl: null,
        height: 1600,
        width: 1200,
        mediaType: "image/png",
        manualReview: null,
        reviewStatus: "pending",
        rightsStatus: "pending",
        rightsRecordIds: [`rights-${assetId}`],
        aiLabelStatus: "not_applicable",
        sourceType: "licensed",
        generationMethod: "owned_upload",
        declaredModel: null,
        generatedAt: null,
        promptVersion: null,
        reproductionReference: null,
        sourceMaterialReferences: [`source-${assetId}`],
      };
      return {
        audience_code: audience.code,
        asset_id: assetId,
        asset_json: asset,
        image_slot,
        review_locked: false,
        storage_key: `${sha256.slice(0, 2)}/${sha256}.png`,
        uploaded_at: "2026-09-08T00:00:00.000Z",
      };
    }),
  );
  const plans = audiences.map((audience) => ({
    audience_code: audience.code,
    definition: {
      ...structuredClone(example.definition),
      audience,
      name: `${audience.label}固定方案`,
    },
    image_slot: "required_alternative",
    asset_id: `${audience.code}-required_alternative`,
    origin: "generated",
    status: "reserved",
  }));
  const query = vi.fn(async (sql: string, values: readonly unknown[] = []) => {
    if (sql.includes("SELECT asset.asset_id,asset.asset_json"))
      return { rows: assets.filter((asset) => asset.audience_code === values[1]) };
    if (sql.includes("to_regclass('image_asset_inspections')"))
      return { rows: [{ present: false }] };
    if (sql.includes("SELECT plan.definition,usage.image_slot"))
      return { rows: plans.filter((plan) => plan.audience_code === values[2]) };
    throw new Error(`Unexpected fixture query: ${sql}`);
  });
  return { modules, assets, plans, client: { query } as unknown as PoolClient };
}

describe("channel outfit completion projection", () => {
  it("projects both ready channels independently and keeps women's top-level compatibility", async () => {
    const data = fixture();
    const original = structuredClone(data.modules);
    const projected = await projectReadyOutfits(data.client, "draft", fortuneDate, data.modules);
    for (const audience of audiences) {
      const channel = projected.audience_channels!.find(
        (item) => item.audience.code === audience.code,
      )!;
      expect(channel.visual_and_rights.looks).toHaveLength(2);
      const alternative = channel.visual_and_rights.looks.find(
        (look) => look.imageSlot === "required_alternative",
      )!;
      expect(alternative.title).toBe(`${audience.label}固定方案`);
      expect(alternative.coverAssetId).toBe(`${audience.code}-required_alternative`);
      expect(alternative.fallbackAssetId).toBe(`${audience.code}-required_primary`);
      expect(alternative.audience.code).toBe(audience.code);
      expect(
        channel.visual_and_rights.assets.every((asset) => asset.assetId.startsWith(audience.code)),
      ).toBe(true);
    }
    const women = projected.audience_channels![0]!;
    expect(projected.visual_and_rights).toEqual(women.visual_and_rights);
    expect(projected.copy_and_formula).toEqual(women.copy_and_formula);
    expect(projected.poster_consistency?.sampleAssetId).toBe("adult_women-required_primary");
    expect(
      new Set(
        projected.audience_channels!.flatMap((channel) =>
          channel.visual_and_rights.looks.map((look) => look.lookId),
        ),
      ).size,
    ).toBe(4);
    expect(data.modules).toEqual(original);
  });

  it("keeps an incomplete male channel incomplete instead of borrowing women's selected images", async () => {
    const data = fixture();
    data.assets.splice(
      data.assets.findIndex((asset) => asset.asset_id === "adult_men-required_alternative"),
      1,
    );
    const projected = await projectReadyOutfits(data.client, "draft", fortuneDate, data.modules);
    expect(projected.audience_channels![0]!.visual_and_rights.looks).toHaveLength(2);
    expect(projected.audience_channels![1]!.visual_and_rights.looks).toHaveLength(0);
    expect(projected.visual_and_rights).toEqual(projected.audience_channels![0]!.visual_and_rights);
  });

  it("rejects a plan with another audience before writing it into the selected channel", async () => {
    const data = fixture();
    data.plans[1]!.definition.audience = audiences[0];
    await expect(
      projectReadyOutfits(data.client, "draft", fortuneDate, data.modules),
    ).rejects.toThrow("another audience");
  });

  it("leaves the top-level visual null while the compatibility channel is still pending", async () => {
    const data = fixture();
    data.assets.splice(
      data.assets.findIndex((asset) => asset.asset_id === "adult_women-required_alternative"),
      1,
    );
    const projected = await projectReadyOutfits(data.client, "draft", fortuneDate, data.modules);
    expect(projected.audience_channels![0]!.visual_and_rights.looks).toHaveLength(0);
    expect(projected.audience_channels![1]!.visual_and_rights.looks).toHaveLength(2);
    expect(projected.visual_and_rights).toBeNull();
    expect(isOutfitSchema("DraftModules", projected)).toBe(true);
  });

  it("gives newly required formula identities a separate channel scope", async () => {
    const data = fixture();
    for (const plan of data.plans) {
      plan.definition.formulaKind = "mono";
      for (const part of plan.definition.parts)
        for (const color of part.colors) color.colorCode = "black";
    }
    const projected = await projectReadyOutfits(data.client, "draft", fortuneDate, data.modules);
    const formulaIds = audiences.map((audience) => {
      const channel = projected.audience_channels!.find(
        (item) => item.audience.code === audience.code,
      )!;
      const look = channel.visual_and_rights.looks.find(
        (item) => item.imageSlot === "required_alternative",
      )!;
      expect(look.formulaId).toBe(`formula-library-required_alternative-${audience.code}`);
      expect(isOutfitSchema("OpaqueId", look.formulaId)).toBe(true);
      return look.formulaId;
    });
    expect(new Set(formulaIds).size).toBe(2);
  });

  it("bounds new scoped look and formula IDs without changing an existing look", async () => {
    const data = fixture();
    const modules = await projectReadyOutfits(data.client, "draft", fortuneDate, data.modules);
    delete modules.audience_channels;
    const existingPrimary = structuredClone(
      modules.visual_and_rights!.looks.find((look) => look.imageSlot === "required_primary")!,
    );
    modules.visual_and_rights!.looks = [existingPrimary];
    modules.copy_and_formula!.outfitFormulas = modules.copy_and_formula!.outfitFormulas.filter(
      (formula) => formula.kind !== "dual",
    );
    const result = projectSelectedOutfit({
      modules,
      identityScope: "a".repeat(64),
      plan: data.plans[0]!.definition,
      fortuneDate,
      imageSlot: "required_alternative",
      asset: data.assets[1]!.asset_json,
      fallbackAssetId: existingPrimary.coverAssetId,
    });
    expect(result.kind).toBe("ready");
    if (result.kind !== "ready") throw new Error(result.message);
    const created = result.modules.visual_and_rights!.looks.find(
      (look) => look.imageSlot === "required_alternative",
    )!;
    expect(created.lookId.length).toBeLessThanOrEqual(80);
    expect(created.formulaId.length).toBeLessThanOrEqual(80);
    expect(isOutfitSchema("OpaqueId", created.lookId)).toBe(true);
    expect(isOutfitSchema("OpaqueId", created.formulaId)).toBe(true);
    expect(
      result.modules.visual_and_rights!.looks.find((look) => look.imageSlot === "required_primary"),
    ).toEqual(existingPrimary);
  });

  it("takes stale-result snapshots only from the requested channel and leaves legacy shape unchanged", async () => {
    const data = fixture();
    const modules = await projectReadyOutfits(data.client, "draft", fortuneDate, data.modules);
    const maleBefore = structuredClone(
      outfitSlotSnapshot(modules, "required_primary", null, audiences[1]),
    );
    expect(maleBefore.look?.coverAssetId).toBe("adult_men-required_primary");
    modules.audience_channels![0]!.visual_and_rights.looks[0]!.coverAssetId = "women-edited";
    expect(outfitSlotSnapshot(modules, "required_primary", null, audiences[1])).toEqual(maleBefore);
    modules.audience_channels![1]!.visual_and_rights.looks[0]!.coverAssetId = "men-edited";
    expect(outfitSlotSnapshot(modules, "required_primary", null, audiences[1])).not.toEqual(
      maleBefore,
    );
    const legacy = outfitSlotSnapshot(modules, "required_primary", null);
    expect(legacy).not.toHaveProperty("audienceCode");
    expect(legacy.look?.coverAssetId).toBe("adult_women-required_primary");
    expect(
      outfitSlotSnapshot(modules, "required_primary", null, {
        code: "adult_general",
        label: "其他频道",
      }),
    ).toMatchObject({ audienceCode: "adult_general", look: null, formula: null });
  });
});
