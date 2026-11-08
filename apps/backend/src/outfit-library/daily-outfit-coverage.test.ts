import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { resolve } from "node:path";
import type { components } from "@five/api-contract";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { isOutfitSchema } from "./outfit-library.validation";
import type { OutfitSelectionInput, SelectableOutfitImage } from "./outfit-selection";

type Candidate = components["schemas"]["OutfitSelectionCandidate"];
const policy = vi.hoisted(() => ({ candidates: new Map<string, Candidate[]>() }));
vi.mock("./outfit-selection", () => ({
  rankOutfitCandidates: (input: OutfitSelectionInput) =>
    policy.candidates.get(`${input.audienceCode}:${input.imageSlot}`) ?? [],
}));
import { planDailyOutfitCoverage } from "./daily-outfit-coverage";

const examples = JSON.parse(
  readFileSync(resolve(process.cwd(), "../../docs/api/examples/outfit-library.json"), "utf8"),
) as Record<string, { example: { value: unknown } }>;
const coordinates = [
  "adult_women:required_primary",
  "adult_women:required_alternative",
  "adult_women:optional",
  "adult_men:required_primary",
  "adult_men:required_alternative",
  "adult_men:optional",
];

function inventory() {
  const images: SelectableOutfitImage[] = [];
  const choice = (name: string, sha = name): Candidate => {
    const plan = structuredClone(examples.plan!.example.value);
    const image = structuredClone(examples.profile!.example.value);
    if (
      !isOutfitSchema("OutfitPlan", plan) ||
      !isOutfitSchema("OutfitImageProfile", image) ||
      image.profile === null
    )
      throw new Error("Invalid coverage fixtures");
    plan.planVersion = `plan-${name}`;
    plan.definition.familyId = `family-${name}`;
    plan.signature = createHash("sha256").update(name).digest("hex");
    image.assetId = `asset-${name}`;
    image.profile.definition.imageGroupId = `group-${name}`;
    images.push({
      image,
      sha256: createHash("sha256").update(sha).digest("hex"),
      deliverable: true,
    });
    return {
      plan,
      assetId: image.assetId,
      requiresGeneration: false,
      hardEligible: true,
      reasons: [],
      imageOrigin: "library",
      previewUrl: null,
    };
  };
  return {
    images,
    choice,
    input: () => ({ fortuneDate: "2026-11-07", plans: [], images, uses: [] }),
  };
}

describe("daily library coverage allocation", () => {
  beforeEach(() => policy.candidates.clear());

  it("fills all six slots without consuming an alternative's sole candidate", () => {
    const data = inventory();
    const onlyAlternative = data.choice("a");
    const flexiblePrimary = data.choice("b");
    policy.candidates.set(coordinates[0]!, [onlyAlternative, flexiblePrimary]);
    policy.candidates.set(coordinates[1]!, [onlyAlternative]);
    for (const key of coordinates.slice(2)) policy.candidates.set(key, [data.choice(key)]);
    const report = planDailyOutfitCoverage(data.input());
    expect(report.complete).toBe(true);
    expect(report.channels[0]!.slots[0]!.selected?.assetId).toBe(flexiblePrimary.assetId);
    expect(report.channels[0]!.slots[1]!.selected?.assetId).toBe(onlyAlternative.assetId);
  });

  it("rejects same-file aliases across genders and reports the occupied slot", () => {
    const data = inventory();
    for (const [index, key] of coordinates.entries())
      policy.candidates.set(key, [data.choice(String(index), index === 3 ? "0" : String(index))]);
    const report = planDailyOutfitCoverage(data.input());
    expect(report.complete).toBe(false);
    expect(report.searchComplete).toBe(true);
    expect(report.channels.reduce((sum, channel) => sum + channel.selectedCount, 0)).toBe(5);
    expect(
      report.channels
        .flatMap((channel) => channel.slots)
        .filter((slot) => slot.blockedByDailyIdentity),
    ).toHaveLength(1);
  });

  it("preserves the scalar rotation policy for families in one joint day assignment", () => {
    const data = inventory();
    const primary = data.choice("family-primary");
    const sameFamily = data.choice("same-family-alternative");
    sameFamily.plan.definition.familyId = primary.plan.definition.familyId;
    const distinctFamily = data.choice("distinct-family-alternative");
    policy.candidates.set(coordinates[0]!, [primary]);
    policy.candidates.set(coordinates[1]!, [sameFamily, distinctFamily]);
    for (const key of coordinates.slice(2)) policy.candidates.set(key, [data.choice(key)]);
    const report = planDailyOutfitCoverage(data.input());
    expect(report.complete).toBe(true);
    expect(report.channels[0]!.slots[1]!.selected?.assetId).toBe(distinctFamily.assetId);
  });

  it("retains existing same-family reservations while new slots use another family", () => {
    const data = inventory();
    const first = data.choice("fixed-one");
    const second = data.choice("fixed-two");
    second.plan.definition.familyId = first.plan.definition.familyId;
    const sameFamily = data.choice("new-same-family");
    sameFamily.plan.definition.familyId = first.plan.definition.familyId;
    const otherFamily = data.choice("new-other-family");
    policy.candidates.set(coordinates[0]!, [first]);
    policy.candidates.set(coordinates[1]!, [second]);
    policy.candidates.set(coordinates[2]!, [sameFamily, otherFamily]);
    for (const key of coordinates.slice(3)) policy.candidates.set(key, [data.choice(key)]);
    const report = planDailyOutfitCoverage({
      ...data.input(),
      fixedSelections: [first, second].map((candidate, i) => ({
        audienceCode: "adult_women" as const,
        imageSlot: i === 0 ? ("required_primary" as const) : ("required_alternative" as const),
        planVersion: candidate.plan.planVersion,
        assetId: candidate.assetId!,
      })),
    });
    expect(report.fixedSelectionProblems).toEqual([]);
    expect(report.complete).toBe(true);
    expect(report.channels[0]!.slots[2]!.selected?.assetId).toBe(otherFamily.assetId);
  });

  it("retains fixed reservations even when a new candidate ranks first", () => {
    const data = inventory();
    const first = data.choice("first");
    const fixed = data.choice("fixed");
    policy.candidates.set(coordinates[0]!, [first, fixed]);
    for (const key of coordinates.slice(1)) policy.candidates.set(key, [data.choice(key)]);
    const report = planDailyOutfitCoverage({
      ...data.input(),
      fixedSelections: [
        {
          audienceCode: "adult_women",
          imageSlot: "required_primary",
          planVersion: fixed.plan.planVersion,
          assetId: fixed.assetId!,
        },
      ],
    });
    expect(report.complete).toBe(true);
    expect(report.fixedSelectionProblems).toEqual([]);
    expect(report.channels[0]!.slots[0]!.selected?.assetId).toBe(fixed.assetId);
  });

  it("flags an invalidated fixed reservation instead of proposing its replacement", () => {
    const data = inventory();
    policy.candidates.set(coordinates[0]!, [data.choice("replacement")]);
    const report = planDailyOutfitCoverage({
      ...data.input(),
      fixedSelections: [
        {
          audienceCode: "adult_women",
          imageSlot: "required_primary",
          planVersion: "removed-plan",
          assetId: "removed-image",
        },
      ],
    });
    expect(report.channels[0]!.slots[0]!.selected).toBeNull();
    expect(report.fixedSelectionProblems).toMatchObject([{ reason: "not_eligible" }]);
  });

  it("preserves an existing valid reservation when later history adds a soft rotation warning", () => {
    const data = inventory();
    const fixed = { ...data.choice("existing"), reasons: ["recently_used" as const] };
    policy.candidates.set(coordinates[0]!, [fixed]);
    const report = planDailyOutfitCoverage({
      ...data.input(),
      fixedSelections: [
        {
          audienceCode: "adult_women",
          imageSlot: "required_primary",
          planVersion: fixed.plan.planVersion,
          assetId: fixed.assetId!,
        },
      ],
    });
    expect(report.fixedSelectionProblems).toEqual([]);
    expect(report.channels[0]!.slots[0]!.selected?.assetId).toBe(fixed.assetId);
    expect(planDailyOutfitCoverage(data.input()).channels[0]!.slots[0]!.selected).toBeNull();
  });

  it("keeps a missing men's channel empty and excludes generation or failed choices", () => {
    const data = inventory();
    const invalid = data.choice("invalid");
    policy.candidates.set(coordinates[0]!, [
      { ...invalid, requiresGeneration: true, assetId: null },
      { ...invalid, hardEligible: false, reasons: ["asset_withdrawn"] },
    ]);
    const report = planDailyOutfitCoverage(data.input());
    expect(report.channels.every((channel) => channel.selectedCount === 0)).toBe(true);
    expect(report.channels[0]!.slots[0]!.reasons).toContain("asset_withdrawn");
    expect(report.channels[1]!.slots.every((slot) => slot.selected === null)).toBe(true);
  });
});
