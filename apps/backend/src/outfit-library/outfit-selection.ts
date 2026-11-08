import type { components } from "@five/api-contract";

import {
  matchingOutfitParts,
  outfitHash,
  planDateReasons,
  reviewedOutfitColor,
} from "./outfit-library.rules";
import type {
  DailyOutfitUse,
  OutfitEligibilityReason,
  OutfitImageProfile,
  OutfitPlan,
} from "./outfit-library.types";
import type { PublishedOutfitImage } from "./outfit-library.types";

type Candidate = components["schemas"]["OutfitSelectionCandidate"];
type ImageSlot = components["schemas"]["DailyImageSlot"];

export const OUTFIT_ROTATION_POLICY = {
  repeatIntervalDays: 14,
  adjacentFamilyDays: 1,
  reservationWindowDays: 30,
} as const;

export type SelectableOutfitPlan = {
  plan: OutfitPlan;
  enabled: boolean;
  selectedTemplateVersion: string | null;
};

export type SelectableOutfitImage = {
  image: OutfitImageProfile;
  sha256: string;
  deliverable: boolean;
  ownGenerationPlanVersions?: readonly string[];
};

// These identities come from the versions recorded by the use, never the latest
// editable template/profile. Unknown legacy identities remain null.
export type OutfitUseEvidence = {
  publishedImages?: readonly PublishedOutfitImage[];
  use: DailyOutfitUse;
  signature: string | null;
  familyId: string | null;
  imageGroupId: string | null;
  sha256: string | null;
};

export type OutfitSibling = {
  audienceCode?: string;
  imageSlot: ImageSlot;
  signature: string | null;
  assetId: string | null;
  imageGroupId: string | null;
  sha256: string | null;
};

export type OutfitSelectionInput = {
  fortuneDate: string;
  colorBasisElement?: components["schemas"]["ElementCode"];
  draftId: string;
  imageSlot: ImageSlot;
  audienceCode: string;
  /** Persisted channel identity; omitted means the legacy slot namespace. */
  channelCode?: string;
  scenarioCode?: string;
  preferredTheme?: string;
  plans: readonly SelectableOutfitPlan[];
  images: readonly SelectableOutfitImage[];
  uses: readonly OutfitUseEvidence[];
  siblings: readonly OutfitSibling[];
  generation: "available" | "unconfigured" | "result_unknown";
};

const SOFT_REASONS = new Set<OutfitEligibilityReason>(["recently_used", "future_reserved"]);

export function outfitCandidateCanBeSelected(candidate: Candidate, allowRecentReuse: boolean) {
  return candidate.hardEligible && (allowRecentReuse || candidate.reasons.length === 0);
}

/** Pending facts may be saved for operator review, but never become ready reuse.
 * A rejected inspection also has incomplete reasons, so inspect the source status. */
export function outfitCandidateCanBeSavedPending(
  candidate: Candidate,
  asset: components["schemas"]["AdminImageAsset"],
  allowRecentReuse: boolean,
): boolean {
  const pendingReasons = new Set<OutfitEligibilityReason>([
    "review_incomplete",
    "rights_incomplete",
    "ai_label_incomplete",
  ]);
  return (
    candidate.imageOrigin === "library" &&
    candidate.assetId === asset.assetId &&
    !candidate.requiresGeneration &&
    asset.reviewStatus === "pending" &&
    asset.rightsStatus !== "rejected" &&
    asset.rightsStatus !== "revoked" &&
    asset.aiLabelStatus !== "failed" &&
    candidate.reasons.some((reason) => pendingReasons.has(reason)) &&
    candidate.reasons.every(
      (reason) => pendingReasons.has(reason) || (allowRecentReuse && SOFT_REASONS.has(reason)),
    )
  );
}

// Pure Gregorian date distances: these strings are already business dates from
// RequestContextResolver/calendar, not wall-clock instants or device local time.
function dayNumber(date: string): number {
  return Date.parse(`${date}T00:00:00Z`) / 86_400_000;
}

function compare(left: string, right: string): number {
  return left < right ? -1 : left > right ? 1 : 0;
}

function sharedIdentity(left: string | null, right: string | null): boolean {
  return left !== null && right !== null && left === right;
}

function inspectPlan(entry: SelectableOutfitPlan, input: OutfitSelectionInput) {
  const { plan } = entry;
  const reasons: OutfitEligibilityReason[] = [];
  if (!entry.enabled) reasons.push("template_disabled");
  if (entry.selectedTemplateVersion !== plan.templateVersion)
    reasons.push("template_version_changed");
  reasons.push(
    ...planDateReasons(
      plan.definition,
      input.fortuneDate,
      input.imageSlot,
      input.colorBasisElement,
    ),
  );
  if (plan.definition.audience.code !== input.audienceCode) reasons.push("audience_mismatch");
  if (input.scenarioCode !== undefined && plan.definition.scenario.code !== input.scenarioCode)
    reasons.push("scenario_mismatch");
  return reasons;
}

function inspectImage(source: SelectableOutfitImage, plan: OutfitPlan, date: string) {
  // These are results produced for this exact draft/plan, not catalogue reuse.
  // Pending checks may accompany first publication; observed contradictions may not.
  if (source.ownGenerationPlanVersions?.includes(plan.planVersion)) {
    const reasons: OutfitEligibilityReason[] = [];
    if (!source.deliverable) reasons.push("asset_unavailable");
    const profile = source.image.profile;
    if (profile?.confirmed) {
      if (!matchingOutfitParts(profile.definition.parts, plan.definition.parts))
        reasons.push("garment_mismatch");
      if (profile.definition.composition !== "full_body") reasons.push("composition_mismatch");
      if (profile.definition.scenario.code !== plan.definition.scenario.code)
        reasons.push("scenario_mismatch");
      if (profile.definition.weight !== plan.definition.weight) reasons.push("weight_mismatch");
      if (!profile.definition.applicableMonths.includes(Number(date.slice(5, 7))))
        reasons.push("month_mismatch");
    }
    return reasons;
  }
  const reasons = [...source.image.reuseEligibility.reasons];
  if (!source.image.reuseEligibility.eligible && reasons.length === 0)
    reasons.push("asset_unavailable");
  if (!source.deliverable) reasons.push("asset_unavailable");
  const profile = source.image.profile;
  if (profile === null) return [...reasons, "classification_pending" as const];
  const definition = profile.definition;
  if (!profile.confirmed || !definition.planVersions.includes(plan.planVersion))
    reasons.push("classification_pending");
  if (!profile.reuseEnabled) reasons.push("reuse_disabled");
  if (definition.composition !== "full_body") reasons.push("composition_mismatch");
  if (!matchingOutfitParts(definition.parts, plan.definition.parts))
    reasons.push("garment_mismatch");
  if (definition.scenario.code !== plan.definition.scenario.code) reasons.push("scenario_mismatch");
  if (definition.weight !== plan.definition.weight) reasons.push("weight_mismatch");
  if (!definition.applicableMonths.includes(Number(date.slice(5, 7))))
    reasons.push("month_mismatch");
  return reasons;
}

function repeatedSibling(
  plan: OutfitPlan,
  source: SelectableOutfitImage | null,
  input: OutfitSelectionInput,
) {
  return input.siblings.some(
    (sibling) =>
      (sibling.imageSlot !== input.imageSlot ||
        (sibling.audienceCode ?? "legacy") !== (input.channelCode ?? "legacy")) &&
      (sharedIdentity(plan.signature, sibling.signature) ||
        sharedIdentity(source?.image.assetId ?? null, sibling.assetId) ||
        sharedIdentity(source?.sha256 ?? null, sibling.sha256) ||
        sharedIdentity(
          source?.image.profile?.definition.imageGroupId ?? null,
          sibling.imageGroupId,
        )),
  );
}

function rotation(
  plan: OutfitPlan,
  source: SelectableOutfitImage | null,
  input: OutfitSelectionInput,
) {
  const targetDay = dayNumber(input.fortuneDate);
  let nearestRepeat = Number.POSITIVE_INFINITY;
  let nearestFamily = Number.POSITIVE_INFINITY;
  const usedDates = new Set<string>();
  const reasons = new Set<OutfitEligibilityReason>();
  for (const evidence of input.uses) {
    const { use } = evidence;
    const published = use.usedAt !== null || use.status === "published";
    // An invalidated choice still needs operator attention, but no longer
    // reserves the old plan/image for a future date. Published history remains.
    const reserved = use.status === "reserved";
    if (!published && !reserved) continue;
    const delta = dayNumber(use.fortuneDate) - targetDay;
    const distance = Math.abs(delta);
    if (!published && distance > OUTFIT_ROTATION_POLICY.reservationWindowDays) continue;
    // Replacing a day's own selection is not another day of repetition. Sibling
    // covers are checked separately, including legacy covers without plan IDs.
    if (
      use.fortuneDate === input.fortuneDate &&
      use.imageSlot === input.imageSlot &&
      (use.audience?.code ?? "legacy") === (input.channelCode ?? "legacy")
    )
      continue;
    const samePlanOrImage =
      sharedIdentity(plan.signature, evidence.signature) ||
      plan.planVersion === use.planVersion ||
      (published && evidence.publishedImages !== undefined
        ? evidence.publishedImages.some(
            (image) =>
              sharedIdentity(source?.image.assetId ?? null, image.assetId) ||
              sharedIdentity(source?.sha256 ?? null, image.sha256) ||
              sharedIdentity(
                source?.image.profile?.definition.imageGroupId ?? null,
                image.imageGroupId,
              ),
          )
        : sharedIdentity(source?.image.assetId ?? null, use.assetId) ||
          sharedIdentity(source?.sha256 ?? null, evidence.sha256) ||
          sharedIdentity(
            source?.image.profile?.definition.imageGroupId ?? null,
            evidence.imageGroupId,
          ));
    const sameFamily = plan.definition.familyId === evidence.familyId;
    if (samePlanOrImage) {
      nearestRepeat = Math.min(nearestRepeat, distance);
      if (published) usedDates.add(use.fortuneDate);
    }
    if (sameFamily) nearestFamily = Math.min(nearestFamily, distance);
    if (
      (samePlanOrImage && distance < OUTFIT_ROTATION_POLICY.repeatIntervalDays) ||
      (sameFamily && distance <= OUTFIT_ROTATION_POLICY.adjacentFamilyDays)
    )
      reasons.add(reserved && delta > 0 ? "future_reserved" : "recently_used");
  }
  return { nearestRepeat, nearestFamily, usedCount: usedDates.size, reasons: [...reasons] };
}

/** Shared selection policy for automatic production and manual correction. No
 * writes, clocks or supplier calls occur here. Adapters must re-read evidence
 * under the reservation transaction before acting on any returned candidate. */
export function rankOutfitCandidates(input: OutfitSelectionInput): Candidate[] {
  const ranked: { candidate: Candidate; scores: number[]; id: string }[] = [];
  for (const entry of input.plans) {
    const { plan } = entry;
    const matchingImages = input.images.filter(
      (source) =>
        source.image.profile?.definition.planVersions.includes(plan.planVersion) ||
        source.ownGenerationPlanVersions?.includes(plan.planVersion),
    );
    // Keep an explicit generation option even when an old image exists. A fresh
    // alternative is considered before soft rotation limits are relaxed.
    for (const source of [...matchingImages, null]) {
      const reasons = inspectPlan(entry, input);
      if (source !== null) reasons.push(...inspectImage(source, plan, input.fortuneDate));
      else if (input.generation !== "available")
        reasons.push(
          input.generation === "result_unknown"
            ? "generation_result_unknown"
            : "generation_unconfigured",
        );
      if (repeatedSibling(plan, source, input)) reasons.push("same_day_duplicate");
      const freshness = rotation(plan, source, input);
      reasons.push(...freshness.reasons);
      const distinctReasons = [...new Set(reasons)];
      const hardEligible = distinctReasons.every((reason) => SOFT_REASONS.has(reason));
      const recent = freshness.reasons.length > 0;
      const candidate: Candidate = {
        imageOrigin:
          source === null
            ? null
            : source.ownGenerationPlanVersions?.includes(plan.planVersion)
              ? "current_generation"
              : "library",
        plan,
        assetId: source?.image.assetId ?? null,
        previewUrl: source?.image.previewUrl ?? null,
        requiresGeneration: source === null,
        hardEligible,
        reasons: distinctReasons,
      };
      ranked.push({
        candidate,
        scores: [
          hardEligible ? 0 : 1,
          recent ? 1 : 0,
          // Prefer a mixed great/secondary plan among equally fresh choices;
          // a different all-great-color style is a valid inventory fallback.
          input.imageSlot === "required_alternative" &&
          new Set(
            plan.definition.parts.flatMap((part) =>
              part.colors.map((color) => reviewedOutfitColor(color.colorCode)?.element),
            ),
          ).size === 1
            ? 1
            : 0,
          // Among scarce candidates, the longest interval wins before cost.
          recent
            ? -Math.min(freshness.nearestRepeat, OUTFIT_ROTATION_POLICY.repeatIntervalDays)
            : 0,
          freshness.nearestFamily <= OUTFIT_ROTATION_POLICY.adjacentFamilyDays ? 1 : 0,
          input.preferredTheme !== undefined &&
          !plan.definition.themeCodes.includes(input.preferredTheme)
            ? 1
            : 0,
          source === null ? 1 : 0,
          freshness.usedCount,
        ],
        id: `${plan.planVersion}:${source?.image.assetId ?? "~generate"}`,
      });
    }
  }
  ranked.sort((a, b) => {
    for (let index = 0; index < a.scores.length; index++) {
      const difference = a.scores[index]! - b.scores[index]!;
      if (difference !== 0) return difference;
    }
    return compare(a.id, b.id);
  });
  return ranked.map(({ candidate }) => candidate);
}

// A candidate's position is only meaningful within one evidence snapshot. The
// adapter binds this digest into its signed cursor and rejects stale pages.
export function outfitCandidateSnapshot(candidates: readonly Candidate[]): string {
  return outfitHash(candidates).slice(0, 32);
}
