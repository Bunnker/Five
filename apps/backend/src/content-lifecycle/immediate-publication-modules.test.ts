import type { components } from "@five/api-contract";
import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";

import { DeterministicDraftGenerator } from "../content-production/deterministic-draft.generator";
import type { StoredDraftImageAsset } from "../daily-images/daily-image-asset.store";
import { prepareImmediatePublicationModules } from "./immediate-publication-modules";
import { evaluateContentPreflight } from "./content-preflight";
import { ContentLifecycleService } from "./content-lifecycle.service";
import { InMemoryContentLifecycleStore } from "./in-memory-content-lifecycle.store";

type DailyImageSlot = components["schemas"]["DailyImageSlot"];

const THREE_SLOT_ORDERS: readonly (readonly DailyImageSlot[])[] = [
  ["required_primary", "required_alternative", "optional"],
  ["required_primary", "optional", "required_alternative"],
  ["required_alternative", "required_primary", "optional"],
  ["required_alternative", "optional", "required_primary"],
  ["optional", "required_primary", "required_alternative"],
  ["optional", "required_alternative", "required_primary"],
];

function candidate(
  imageSlot: DailyImageSlot | null,
  suffix = imageSlot ?? "legacy",
): StoredDraftImageAsset {
  const assetId = `asset-${suffix}`;
  const sha256 = createHash("sha256").update(suffix).digest("hex");
  return {
    asset: {
      aiLabelStatus: "pending",
      altText: `${suffix} 自动生成穿搭图`,
      assetId,
      declaredModel: "gpt-image-2",
      fileUrl: null,
      generatedAt: "2026-08-02T10:00:00.000Z",
      generationMethod: "external_tool",
      height: 1600,
      manualReview: null,
      mediaType: "image/png",
      promptVersion: "five-look-v1",
      reproductionReference: `request-${suffix}`,
      reviewStatus: "pending",
      rightsRecordIds: [`rights-${suffix}`],
      rightsStatus: "pending",
      sha256,
      sourceMaterialReferences: [`source-${suffix}`],
      sourceType: "ai_generated",
      width: 1200,
    },
    draftId: "draft-slot-freeze",
    fortuneDate: "2026-08-03",
    imageSlot,
    reviewLocked: false,
    selectionSource: "automatic_generation",
    selectedForSlot: true,
    storageKey: `${sha256.slice(0, 2)}/${sha256}.png`,
    uploadedAt: "2026-08-02T10:00:00.000Z",
  };
}

function modules() {
  return new DeterministicDraftGenerator().generate("2026-08-03");
}

function reviewed(source: StoredDraftImageAsset): StoredDraftImageAsset {
  return {
    ...source,
    asset: {
      ...source.asset,
      reviewStatus: "approved",
      rightsStatus: "cleared",
      aiLabelStatus: "complete",
      manualReview: {
        aiLabelCompliance: "passed",
        colorAndCopyConsistency: "passed",
        garmentAndPersonIntegrity: "passed",
        mobileAndWechatPreview: "passed",
        notes: "测试检查完成",
        reviewId: `review-${source.asset.assetId}`,
        reviewedAt: source.uploadedAt,
        reviewerAccountId: "test-operator",
        rightsAndIdentityRisk: "passed",
        scenarioAndImitability: "passed",
      },
    },
  };
}

describe("immediate publication named image slots", () => {
  it("reports unfinished men's checks on their own codes even when the compatibility channel passes", () => {
    const women = { code: "adult_women", label: "成年女性" };
    const men = { code: "adult_men", label: "成年男性" };
    const draft = new DeterministicDraftGenerator().generate("2026-08-03", [women, men]);
    const candidates = [women, men].flatMap((audience) =>
      (["required_primary", "required_alternative", "optional"] as const).map((slot) => {
        const source = { ...candidate(slot, `${audience.code}-${slot}`), audience };
        return audience.code === women.code ? reviewed(source) : source;
      }),
    );
    const prepared = prepareImmediatePublicationModules(draft, candidates)!;
    const checks = evaluateContentPreflight(prepared, [], "2026-08-03");
    expect(checks).toContainEqual(
      expect.objectContaining({ code: "reference_integrity", status: "passed" }),
    );
    for (const code of ["required_images", "visual_and_rights", "ai_label", "poster_consistency"])
      expect(checks).toContainEqual(
        expect.objectContaining({
          code,
          status: "failed",
          message: expect.stringContaining("成年男性"),
        }),
      );

    const completed = prepareImmediatePublicationModules(draft, candidates.map(reviewed))!;
    expect(
      evaluateContentPreflight(completed, [], "2026-08-03").filter(
        (check) => check.code !== "master_review_evidence" && check.status !== "passed",
      ),
    ).toEqual([]);
  });

  it.each([
    { code: "adult_women", label: "成年女性" },
    { code: "adult_men", label: "成年男性" },
  ])(
    "freezes and preflights one explicit $code channel without requiring another audience",
    async (audience) => {
      const draft = new DeterministicDraftGenerator().generate("2026-08-03", [audience]);
      const candidates = ["required_primary", "required_alternative", "optional"].map(
        (imageSlot) => ({
          ...candidate(imageSlot as DailyImageSlot),
          audience,
        }),
      );
      const store = new InMemoryContentLifecycleStore();
      const now = "2026-08-02T10:00:00.000Z";
      await store.transaction(async (transaction) => {
        await transaction.insertDraft({
          draft: {
            draftId: "draft-slot-freeze",
            fortuneDate: "2026-08-03",
            state: "draft",
            draftRevision: 1,
            modules: draft,
            createdAt: now,
            updatedAt: now,
          },
          submittedContentVersion: null,
        });
        for (const selected of candidates) {
          await transaction.insertDraftImageAsset(selected);
          await transaction.selectDraftImageAssetForSlot({
            actorId: "test-operator",
            audience,
            assetId: selected.asset.assetId,
            draftId: selected.draftId,
            imageSlot: selected.imageSlot!,
            reason: "选用频道素材",
            requestId: "single-channel-select",
            selectedAt: now,
            selectionSource: "manual_selection",
          });
        }
      });
      const service = new ContentLifecycleService(store, { now: () => new Date(now) });
      const submitted = await service.submitAutomaticProductionDraft({
        actorId: "test-operator",
        draftId: "draft-slot-freeze",
        expectedDraftRevision: 1,
        idempotencyKey: `freeze-single-${audience.code}`,
        requestId: "single-channel-freeze",
      });
      expect(submitted.kind).toBe("submitted");
      if (submitted.kind !== "submitted") throw new Error("single channel freeze failed");
      const view = await store.readVersionView(submitted.result.contentVersion);
      const imageSet = await store.readDailyImageSet(submitted.result.contentVersion);
      expect(view!.version.snapshot.audience_channels).toHaveLength(1);
      expect(imageSet!.slots).toHaveLength(3);
      expect(imageSet!.slots.every((slot) => slot.audience?.code === audience.code)).toBe(true);
      const checks = evaluateContentPreflight(view!.version.snapshot, [], "2026-08-03", imageSet);
      expect(
        checks.filter(
          (check) =>
            ["copy_and_formula", "reference_integrity"].includes(check.code) &&
            check.status !== "passed",
        ),
      ).toEqual([]);
      const wrongSlots = structuredClone(imageSet!);
      wrongSlots.slots[0]!.audience = { code: "wrong_channel", label: "错配频道" };
      expect(
        evaluateContentPreflight(view!.version.snapshot, [], "2026-08-03", wrongSlots),
      ).toContainEqual(expect.objectContaining({ code: "reference_integrity", status: "failed" }));
    },
  );

  it("rejects duplicate channel identities, mixed audience copy and broken channel references", () => {
    const audience = { code: "adult_men", label: "成年男性" };
    const draft = new DeterministicDraftGenerator().generate("2026-08-03", [audience]);
    expect(prepareImmediatePublicationModules(draft, [])).toBeNull();
    expect(evaluateContentPreflight(draft, [], "2026-08-03")).toContainEqual(
      expect.objectContaining({ code: "reference_integrity", status: "failed" }),
    );
    const prepared = prepareImmediatePublicationModules(draft, [
      { ...candidate("required_primary"), audience },
      { ...candidate("required_alternative"), audience },
      { ...candidate("optional"), audience },
    ])!;
    const variants = [
      structuredClone(prepared),
      structuredClone(prepared),
      structuredClone(prepared),
    ];
    variants[0]!.audience_channels!.push(structuredClone(variants[0]!.audience_channels![0]!));
    variants[1]!.audience_channels![0]!.copy_and_formula.outfitFormulas[0]!.audience = {
      code: "adult_women",
      label: "成年女性",
    };
    variants[2]!.audience_channels![0]!.visual_and_rights.looks[0]!.formulaId = "missing-formula";
    for (const snapshot of variants)
      expect(evaluateContentPreflight(snapshot, [], "2026-08-03")).toContainEqual(
        expect.objectContaining({ code: "reference_integrity", status: "failed" }),
      );
    expect(
      prepareImmediatePublicationModules(draft, [{ ...candidate("required_primary"), audience }]),
    ).toBeNull();
    expect(
      prepareImmediatePublicationModules(draft, [
        { ...candidate("required_primary"), audience },
        {
          ...candidate("required_alternative"),
          audience: { code: "adult_women", label: "成年女性" },
        },
      ]),
    ).toBeNull();
  });

  it("keeps the real third-slot identity when the mixed alternative is missing", () => {
    const prepared = prepareImmediatePublicationModules(modules(), [
      candidate("required_primary"),
      candidate("optional"),
    ]);
    expect(
      prepared?.visual_and_rights?.looks.map((look) => [
        look.imageSlot,
        look.sortOrder,
        look.requiredForPublish,
      ]),
    ).toEqual([
      ["required_primary", 1, true],
      ["optional", 3, false],
    ]);
    expect(prepared?.visual_and_rights?.looks[0]?.fallbackAssetId).toBe("asset-optional");
  });
  it("does not publish an alternative and third slot without a main outfit", () => {
    expect(
      prepareImmediatePublicationModules(modules(), [
        candidate("required_alternative"),
        candidate("optional"),
      ]),
    ).toBeNull();
  });
  it.each(THREE_SLOT_ORDERS)(
    "freezes each generated candidate into its declared slot for order %j",
    (...order) => {
      const prepared = prepareImmediatePublicationModules(
        modules(),
        order.map((slot) => candidate(slot)),
      );
      const looks = prepared?.visual_and_rights?.looks;

      expect(looks?.map(({ imageSlot }) => imageSlot)).toEqual([
        "required_primary",
        "required_alternative",
        "optional",
      ]);
      expect(looks?.find(({ imageSlot }) => imageSlot === "required_primary")?.coverAssetId).toBe(
        "asset-required_primary",
      );
      expect(
        looks?.find(({ imageSlot }) => imageSlot === "required_alternative")?.coverAssetId,
      ).toBe("asset-required_alternative");
      expect(looks?.find(({ imageSlot }) => imageSlot === "optional")?.coverAssetId).toBe(
        "asset-optional",
      );
    },
  );

  it("publishes when both required slots are named and optional was not requested", () => {
    const prepared = prepareImmediatePublicationModules(modules(), [
      candidate("required_alternative"),
      candidate("required_primary"),
    ]);

    expect(prepared?.visual_and_rights?.looks.map(({ imageSlot }) => imageSlot)).toEqual([
      "required_primary",
      "required_alternative",
    ]);
  });

  it("never guesses slots for historical candidates with null image_slot", () => {
    expect(
      prepareImmediatePublicationModules(modules(), [
        candidate(null, "legacy-a"),
        candidate(null, "legacy-b"),
        candidate(null, "legacy-c"),
      ]),
    ).toBeNull();
  });

  it("rejects an ambiguous duplicate named slot", () => {
    expect(
      prepareImmediatePublicationModules(modules(), [
        candidate("required_primary", "primary-a"),
        candidate("required_primary", "primary-b"),
        candidate("required_alternative"),
      ]),
    ).toBeNull();
  });

  it("ignores unselected history and freezes only the explicit candidate for each slot", () => {
    const historical = {
      ...candidate("required_primary", "primary-history"),
      selectedForSlot: false,
    };
    const prepared = prepareImmediatePublicationModules(modules(), [
      historical,
      candidate("required_primary", "primary-selected"),
      candidate("required_alternative", "alternative-selected"),
    ]);

    expect(
      prepared?.visual_and_rights?.looks.find(({ imageSlot }) => imageSlot === "required_primary")
        ?.coverAssetId,
    ).toBe("asset-primary-selected");
  });

  it("rejects two required selections with distinct ids but identical bytes", () => {
    const primary = candidate("required_primary", "primary-same-bytes");
    const alternative = candidate("required_alternative", "alternative-same-bytes");

    expect(
      prepareImmediatePublicationModules(modules(), [
        primary,
        {
          ...alternative,
          asset: { ...alternative.asset, sha256: primary.asset.sha256 },
        },
      ]),
    ).toBeNull();
  });
});
