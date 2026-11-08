import { readFileSync } from "node:fs";
import { resolve } from "node:path";

import { describe, expect, it } from "vitest";
import type { components } from "@five/api-contract";

import { outfitPlanSignature } from "./outfit-library.rules";
import { isOutfitSchema } from "./outfit-library.validation";
import {
  outfitCandidateCanBeSelected,
  outfitCandidateCanBeSavedPending,
  rankOutfitCandidates,
  type OutfitSelectionInput,
  type OutfitUseEvidence,
  type SelectableOutfitImage,
} from "./outfit-selection";

const fixtures = JSON.parse(
  readFileSync(resolve(process.cwd(), "../../docs/api/examples/outfit-library.json"), "utf8"),
) as Record<string, { example: { value: unknown } }>;

function setup(): OutfitSelectionInput {
  const plan = structuredClone(fixtures.plan?.example.value);
  const image = structuredClone(fixtures.profile?.example.value);
  if (!isOutfitSchema("OutfitPlan", plan) || !isOutfitSchema("OutfitImageProfile", image))
    throw new Error("Invalid selection fixtures");
  if (image.profile === null) throw new Error("Missing profile");
  plan.signature = outfitPlanSignature(plan.definition);
  image.profile.definition.planVersions = [plan.planVersion];
  return {
    fortuneDate: "2026-09-08",
    draftId: "target-draft",
    imageSlot: "required_alternative",
    audienceCode: plan.definition.audience.code,
    plans: [{ plan, enabled: true, selectedTemplateVersion: plan.templateVersion }],
    images: [{ image, sha256: "a".repeat(64), deliverable: true }],
    uses: [],
    siblings: [],
    generation: "available",
  };
}

function evidence(input: OutfitSelectionInput, date: string, published = true): OutfitUseEvidence {
  const use = structuredClone(fixtures.use?.example.value);
  if (!isOutfitSchema("DailyOutfitUse", use)) throw new Error("Invalid use fixture");
  const { plan } = input.plans[0]!;
  const { image, sha256 } = input.images[0]!;
  return {
    use: {
      ...use,
      useId: `use-${date}`,
      fortuneDate: date,
      draftId: `draft-${date}`,
      planVersion: plan.planVersion,
      assetId: image.assetId,
      status: published ? "published" : "reserved",
      contentVersion: published ? `version-${date}` : null,
      usedAt: published ? `${date}T00:00:00Z` : null,
    },
    familyId: plan.definition.familyId,
    signature: plan.signature,
    imageGroupId: image.profile!.definition.imageGroupId,
    sha256,
  };
}

function imageCandidate(input: OutfitSelectionInput) {
  return rankOutfitCandidates(input).find((candidate) => !candidate.requiresGeneration)!;
}

function alternative(input: OutfitSelectionInput) {
  const entry = structuredClone(input.plans[0]!);
  entry.plan.planVersion = "plan-another-structure";
  entry.plan.definition.familyId = "another_structure";
  entry.plan.definition.parts[0]!.silhouette = "另一种版型";
  entry.plan.signature = outfitPlanSignature(entry.plan.definition);
  return entry;
}

describe("daily outfit selection", () => {
  it("keeps duplicate-image checks across channels even when slot names match", () => {
    const input = setup();
    input.channelCode = "adult_women";
    const source = input.images[0]!;
    input.siblings = [
      {
        audienceCode: "adult_men",
        imageSlot: input.imageSlot,
        assetId: source.image.assetId,
        sha256: source.sha256,
        signature: null,
        imageGroupId: null,
      },
    ];
    expect(imageCandidate(input).reasons).toContain("same_day_duplicate");
    input.siblings[0]!.audienceCode = "adult_women";
    expect(imageCandidate(input).reasons).not.toContain("same_day_duplicate");
  });

  it("does not ignore same-day history from the other channel's same slot", () => {
    const input = setup();
    input.channelCode = "adult_women";
    const history = evidence(input, input.fortuneDate);
    history.use.imageSlot = input.imageSlot;
    history.use.audience = { code: "adult_men", label: "成年男性" };
    input.uses = [history];
    expect(imageCandidate(input).reasons).toContain("recently_used");
    history.use.audience = { code: "adult_women", label: "成年女性" };
    expect(imageCandidate(input).reasons).not.toContain("recently_used");
  });

  it("does not let pending-draft consent admit failed, mismatched or withdrawn images", () => {
    const input = setup();
    const asset = structuredClone(
      (fixtures.imageUploadNew!.example.value as components["schemas"]["OutfitImageUploadResult"])
        .asset,
    );
    asset.assetId = input.images[0]!.image.assetId;
    asset.reviewStatus = "pending";
    const candidate = {
      ...imageCandidate(input),
      hardEligible: false,
      reasons: ["review_incomplete" as const],
    };
    expect(outfitCandidateCanBeSavedPending(candidate, asset, false)).toBe(true);
    expect(outfitCandidateCanBeSelected(candidate, true)).toBe(false);
    for (const reason of [
      "color_mismatch",
      "garment_mismatch",
      "asset_withdrawn",
      "same_day_duplicate",
      "classification_pending",
    ] as const)
      expect(
        outfitCandidateCanBeSavedPending(
          { ...candidate, reasons: [...candidate.reasons, reason] },
          asset,
          true,
        ),
      ).toBe(false);
    for (const reviewStatus of ["rejected", "withdrawn"] as const)
      expect(outfitCandidateCanBeSavedPending(candidate, { ...asset, reviewStatus }, true)).toBe(
        false,
      );
    expect(
      outfitCandidateCanBeSavedPending(candidate, { ...asset, rightsStatus: "revoked" }, true),
    ).toBe(false);
    expect(
      outfitCandidateCanBeSavedPending(candidate, { ...asset, aiLabelStatus: "failed" }, true),
    ).toBe(false);
    const repeated = { ...candidate, reasons: [...candidate.reasons, "recently_used" as const] };
    expect(outfitCandidateCanBeSavedPending(repeated, asset, false)).toBe(false);
    expect(outfitCandidateCanBeSavedPending(repeated, asset, true)).toBe(true);
  });
  it("releases future occupancy for invalidated selections while retaining their actual published history", () => {
    const input = setup();
    const invalidated = evidence(input, "2026-09-10", false);
    invalidated.use.status = "replacement_required";
    input.uses = [invalidated];
    expect(imageCandidate(input).reasons).toEqual([]);
    const published = evidence(input, "2026-09-07", true);
    published.use.status = "replacement_required";
    input.uses = [published];
    expect(imageCandidate(input).reasons).toContain("recently_used");
  });
  it("uses delivered image identities instead of a selected cover replaced by fallback", () => {
    const input = setup();
    const published = evidence(input, "2026-09-07");
    published.signature = "another-plan-signature";
    published.familyId = "another-family";
    published.use.planVersion = "another-plan";
    published.publishedImages = [
      { assetId: "fallback-image", sha256: "b".repeat(64), imageGroupId: null },
    ];
    input.uses = [published];
    expect(imageCandidate(input).reasons).toEqual([]);
    input.images[0]!.sha256 = "b".repeat(64);
    expect(imageCandidate(input).reasons).toContain("recently_used");
  });
  it("prefers an exact reusable image to generation and returns the frozen plan", () => {
    const input = setup();
    const first = rankOutfitCandidates(input)[0]!;
    expect(first).toMatchObject({ hardEligible: true, requiresGeneration: false, reasons: [] });
    expect(first.plan).toEqual(input.plans[0]!.plan);
    expect(isOutfitSchema("OutfitSelectionCandidate", first)).toBe(true);
  });

  it("does not exchange garment color positions even when the color set is identical", () => {
    const input = setup();
    const parts = input.images[0]!.image.profile!.definition.parts;
    const firstColor = parts[0]!.colors[0]!.colorCode;
    parts[0]!.colors[0]!.colorCode = parts[1]!.colors[0]!.colorCode;
    parts[1]!.colors[0]!.colorCode = firstColor;
    const candidate = imageCandidate(input);
    expect(candidate.reasons).toContain("garment_mismatch");
    expect(outfitCandidateCanBeSelected(candidate, true)).toBe(false);
  });

  it.each(["detail", "outfit_board"] as const)(
    "does not use a %s image as a full outfit cover",
    (composition) => {
      const input = setup();
      input.images[0]!.image.profile!.definition.composition = composition;
      expect(imageCandidate(input)).toMatchObject({
        hardEligible: false,
        reasons: ["composition_mismatch"],
      });
    },
  );

  it("checks the target month, date colors, audience and selected template version", () => {
    const input = setup();
    input.fortuneDate = "2026-12-09";
    input.audienceCode = "another_audience";
    input.plans[0]!.enabled = false;
    input.plans[0]!.selectedTemplateVersion = "new-template-version";
    expect(imageCandidate(input).reasons).toEqual(
      expect.arrayContaining([
        "month_mismatch",
        "color_mismatch",
        "audience_mismatch",
        "template_disabled",
        "template_version_changed",
      ]),
    );
  });

  it.each([
    "asset_withdrawn",
    "rights_incomplete",
    "ai_label_incomplete",
    "review_incomplete",
  ] as const)("does not relax %s when recent reuse is allowed", (reason) => {
    const input = setup();
    input.images[0]!.image.reuseEligibility = { eligible: false, reasons: [reason] };
    expect(outfitCandidateCanBeSelected(imageCandidate(input), true)).toBe(false);
  });

  it("rejects unavailable bytes and incomplete, paused or mismatching classification", () => {
    const input = setup();
    const image = input.images[0]!;
    image.deliverable = false;
    image.image.profile!.confirmed = false;
    image.image.profile!.reuseEnabled = false;
    image.image.profile!.definition.weight = "warm";
    expect(imageCandidate(input).reasons).toEqual(
      expect.arrayContaining([
        "asset_unavailable",
        "classification_pending",
        "reuse_disabled",
        "weight_mismatch",
      ]),
    );
  });

  it("rejects a sibling plan, byte-identical alias or another crop in the same image group", () => {
    for (const identity of ["signature", "sha256", "imageGroupId"] as const) {
      const input = setup();
      const observed = evidence(input, input.fortuneDate);
      input.siblings = [
        {
          imageSlot: "required_primary",
          assetId: null,
          signature: null,
          sha256: null,
          imageGroupId: null,
          [identity]: observed[identity],
        },
      ];
      const candidate = imageCandidate(input);
      expect(candidate.reasons).toContain("same_day_duplicate");
      expect(outfitCandidateCanBeSelected(candidate, true)).toBe(false);
    }
  });

  it("counts the 14-day boundary by content dates", () => {
    const input = setup();
    input.uses = [evidence(input, "2026-08-25")];
    expect(imageCandidate(input).reasons).toEqual([]);
    input.uses = [evidence(input, "2026-08-26")];
    const candidate = imageCandidate(input);
    expect(candidate).toMatchObject({ hardEligible: true, reasons: ["recently_used"] });
    expect(outfitCandidateCanBeSelected(candidate, false)).toBe(false);
    expect(outfitCandidateCanBeSelected(candidate, true)).toBe(true);
  });

  it("considers future reservations, including ones still waiting for an image", () => {
    const input = setup();
    const pending = evidence(input, "2026-09-10", false);
    pending.use.assetId = null;
    pending.use.profileRevision = null;
    pending.use.origin = "generated";
    pending.sha256 = null;
    pending.imageGroupId = null;
    input.uses = [pending];
    expect(imageCandidate(input).reasons).toEqual(["future_reserved"]);
  });

  it("drops cancelled unused reservations but retains actual published use after release", () => {
    const input = setup();
    const cancelled = evidence(input, "2026-09-10", false);
    cancelled.use.status = "released";
    input.uses = [cancelled];
    expect(imageCandidate(input).reasons).toEqual([]);
    const released = evidence(input, "2026-09-07");
    released.use.status = "released";
    input.uses = [released];
    expect(imageCandidate(input).reasons).toEqual(["recently_used"]);
  });

  it("does not count replacing a day's own slot as another day of repetition", () => {
    const input = setup();
    input.uses = [evidence(input, input.fortuneDate)];
    input.uses[0]!.use.imageSlot = input.imageSlot;
    expect(imageCandidate(input).reasons).toEqual([]);
  });

  it("prefers another garment structure to reusing yesterday's plan", () => {
    const input = setup();
    input.uses = [evidence(input, "2026-09-07")];
    const other = alternative(input);
    input.plans = [...input.plans, other];
    expect(rankOutfitCandidates(input)[0]).toMatchObject({
      plan: { planVersion: other.plan.planVersion },
      requiresGeneration: true,
      reasons: [],
    });
    input.generation = "unconfigured";
    expect(rankOutfitCandidates(input)[0]).toMatchObject({
      requiresGeneration: false,
      hardEligible: true,
    });
  });

  it("avoids the adjacent template family even if the color plan differs", () => {
    const input = setup();
    const previous = evidence(input, "2026-09-07");
    previous.signature = "different-colors";
    previous.sha256 = null;
    previous.imageGroupId = null;
    previous.use.planVersion = "another-plan";
    previous.use.assetId = "another-asset";
    input.uses = [previous];
    expect(imageCandidate(input).reasons).toEqual(["recently_used"]);
  });

  it("uses stable IDs and unique published dates rather than number of version replacements", () => {
    const input = setup();
    const source = input.images[0]!;
    const alias: SelectableOutfitImage = structuredClone(source);
    alias.image.assetId = "another-image";
    const used = evidence(input, "2026-08-01");
    input.uses = [used, { ...used, use: { ...used.use, useId: "replacement" } }];
    input.images = [source, alias];
    const first = rankOutfitCandidates(input);
    input.images = [alias, source];
    expect(rankOutfitCandidates(input)).toEqual(first);
    input.uses = [used];
    expect(rankOutfitCandidates(input)).toEqual(first);
  });

  it("reports uncertain generation without making a paid request or hiding safe reusable images", () => {
    const input = setup();
    input.generation = "result_unknown";
    const candidates = rankOutfitCandidates(input);
    expect(candidates[0]).toMatchObject({ requiresGeneration: false, hardEligible: true });
    expect(candidates.find((candidate) => candidate.requiresGeneration)).toMatchObject({
      hardEligible: false,
      reasons: ["generation_result_unknown"],
    });
  });
});
