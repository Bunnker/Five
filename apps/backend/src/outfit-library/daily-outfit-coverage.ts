import type { components } from "@five/api-contract";
import {
  rankOutfitCandidates,
  type OutfitUseEvidence,
  type SelectableOutfitImage,
  type SelectableOutfitPlan,
} from "./outfit-selection";

type Candidate = components["schemas"]["OutfitSelectionCandidate"];
type Slot = components["schemas"]["DailyImageSlot"];
type Reason = components["schemas"]["OutfitEligibilityReason"];
const AUDIENCES = [
  { code: "adult_women", label: "成年女性" },
  { code: "adult_men", label: "成年男性" },
] as const;
const SLOTS = ["required_primary", "required_alternative", "optional"] as const;
const MAX_SEARCH_STATES = 50_000;

export type DailyOutfitCoverageInput = {
  fortuneDate: string;
  colorBasisElement?: components["schemas"]["ElementCode"];
  draftId?: string;
  plans: readonly SelectableOutfitPlan[];
  images: readonly SelectableOutfitImage[];
  uses: readonly OutfitUseEvidence[];
  fixedSelections?: readonly {
    audienceCode: components["schemas"]["ProductionChannelAudienceCode"];
    imageSlot: Slot;
    planVersion: string;
    assetId: string;
  }[];
};

type Choice = {
  candidate: Candidate;
  identities: readonly string[];
  familyId: string;
  index: number;
};
type Row = { index: number; weight: number; choices: Choice[] };
type Solution = { score: number; choices: Map<number, Choice> };

/** Plan one date against an evidence snapshot. Writes and cross-date reservations
 * belong to the caller's transaction. A bounded search reports uncertainty. */
export function planDailyOutfitCoverage(input: DailyOutfitCoverageInput) {
  const images = new Map(input.images.map((image) => [image.image.assetId, image]));
  const evaluations = AUDIENCES.flatMap((audience) =>
    SLOTS.map((imageSlot) => {
      const ranked = rankOutfitCandidates({
        ...input,
        draftId: input.draftId ?? `coverage-${input.fortuneDate}`,
        imageSlot,
        audienceCode: audience.code,
        channelCode: audience.code,
        plans: input.plans.filter((entry) => entry.plan.definition.audience.code === audience.code),
        siblings: [],
        generation: "unconfigured",
        uses: input.uses.filter(
          ({ use }) =>
            use.draftId !== input.draftId || use.usedAt !== null || use.status === "published",
        ),
      });
      const seen = new Set<string>();
      const choices: Choice[] = [];
      const fixedChoices: Choice[] = [];
      for (const candidate of ranked) {
        if (candidate.requiresGeneration || candidate.assetId === null || !candidate.hardEligible)
          continue;
        const source = images.get(candidate.assetId);
        if (source === undefined || candidate.imageOrigin !== "library") continue;
        const identities = [
          `asset:${candidate.assetId}`,
          `sha:${source.sha256}`,
          `signature:${candidate.plan.signature}`,
        ];
        const group = source.image.profile?.definition.imageGroupId;
        if (group) identities.push(`group:${group}`);
        const key = identities.join("|");
        if (seen.has(key)) continue;
        seen.add(key);
        const choice = {
          candidate,
          identities,
          familyId: candidate.plan.definition.familyId,
          index: fixedChoices.length,
        };
        fixedChoices.push(choice);
        if (candidate.reasons.length === 0) choices.push(choice);
      }
      const reasons = [...new Set(ranked.flatMap((candidate) => candidate.reasons))];
      if (ranked.length === 0 || ranked.every((candidate) => candidate.requiresGeneration))
        reasons.push("asset_unavailable");
      return {
        audience,
        imageSlot,
        choices,
        fixedChoices,
        reasons: [...new Set(reasons)] as Reason[],
      };
    }),
  );
  const fixed = new Map<number, Choice>();
  const fixedRows = new Set<number>();
  const occupied = new Set<string>();
  const fixedFamilies = new Set<string>();
  const fixedSelectionProblems: {
    audienceCode: string;
    imageSlot: Slot;
    reason: "not_eligible" | "duplicate_slot" | "identity_conflict";
  }[] = [];
  for (const selection of input.fixedSelections ?? []) {
    const index = evaluations.findIndex(
      (row) =>
        row.audience.code === selection.audienceCode && row.imageSlot === selection.imageSlot,
    );
    const choice = evaluations[index]?.fixedChoices.find(
      ({ candidate }) =>
        candidate.plan.planVersion === selection.planVersion &&
        candidate.assetId === selection.assetId,
    );
    const reason = fixedRows.has(index)
      ? "duplicate_slot"
      : choice === undefined
        ? "not_eligible"
        : choice.identities.some((identity) => occupied.has(identity))
          ? "identity_conflict"
          : null;
    fixedRows.add(index);
    if (reason !== null || choice === undefined) {
      fixedSelectionProblems.push({
        audienceCode: selection.audienceCode,
        imageSlot: selection.imageSlot,
        reason: reason ?? "not_eligible",
      });
      continue;
    }
    fixed.set(index, choice);
    for (const identity of choice.identities) occupied.add(identity);
    fixedFamilies.add(choice.familyId);
  }
  // Scalar ranking sees same-day family reuse through persisted sibling uses.
  // A joint assignment ranks before those uses exist, so apply that rotation
  // constraint to new choices here. Existing soft-warning reservations remain.
  const rows: Row[] = evaluations
    .map((row, index) => ({
      index,
      weight: row.imageSlot === "optional" ? 1 : 10,
      choices: row.choices.filter(
        (choice) =>
          !fixedFamilies.has(choice.familyId) &&
          !choice.identities.some((identity) => occupied.has(identity)),
      ),
    }))
    .filter((row) => !fixedRows.has(row.index));
  const memo = new Map<string, Solution>();
  let examinedStates = 0;
  let limitReached = false;
  function solve(remaining: Row[]): Solution {
    if (remaining.length === 0) return { score: 0, choices: new Map() };
    const key = remaining
      .map((row) => `${row.index}:${row.choices.map((choice) => choice.index).join(",")}`)
      .join(";");
    const cached = memo.get(key);
    if (cached !== undefined) return cached;
    if (++examinedStates > MAX_SEARCH_STATES) {
      limitReached = true;
      return { score: 0, choices: new Map() };
    }
    // The most constrained slot goes first so a flexible primary does not
    // consume the only image that can fill an alternative.
    const ordered = [...remaining].sort(
      (a, b) => a.choices.length - b.choices.length || a.index - b.index,
    );
    const row = ordered[0]!;
    const rest = ordered.slice(1).sort((a, b) => a.index - b.index);
    const upperBound = remaining.reduce(
      (sum, item) => sum + (item.choices.length > 0 ? item.weight : 0),
      0,
    );
    let best: Solution = { score: 0, choices: new Map() };
    for (const choice of row.choices) {
      const occupied = new Set(choice.identities);
      const available = rest.map((item) => ({
        ...item,
        choices: item.choices.filter(
          (candidate) =>
            candidate.familyId !== choice.familyId &&
            !candidate.identities.some((identity) => occupied.has(identity)),
        ),
      }));
      const tail = solve(available);
      if (row.weight + tail.score > best.score)
        best = {
          score: row.weight + tail.score,
          choices: new Map([[row.index, choice], ...tail.choices]),
        };
      if (best.score === upperBound) break;
    }
    if (best.score < upperBound) {
      const skipped = solve(rest);
      if (skipped.score > best.score) best = skipped;
    }
    if (!limitReached) memo.set(key, best);
    return best;
  }
  const solution = solve(rows);
  for (const [index, choice] of fixed) solution.choices.set(index, choice);
  const complete =
    solution.choices.size === evaluations.length && fixedSelectionProblems.length === 0;
  const selectedIdentities = new Set(
    [...solution.choices.values()].flatMap((choice) => choice.identities),
  );
  const selectedFamilies = new Set([...solution.choices.values()].map((choice) => choice.familyId));
  return {
    fortuneDate: input.fortuneDate,
    complete,
    searchComplete: complete || !limitReached,
    examinedStates,
    fixedSelectionProblems,
    channels: AUDIENCES.map((audience) => {
      const slots = evaluations.flatMap((row, index) =>
        row.audience.code === audience.code
          ? [
              {
                imageSlot: row.imageSlot as Slot,
                selected: solution.choices.get(index)?.candidate ?? null,
                eligibleCount: row.choices.length,
                reasons: solution.choices.has(index) ? [] : row.reasons,
                blockedByDailyIdentity:
                  !limitReached &&
                  !fixedRows.has(index) &&
                  !solution.choices.has(index) &&
                  row.choices.some((choice) =>
                    choice.identities.some((identity) => selectedIdentities.has(identity)),
                  ),
                blockedByFamilyRotation:
                  !limitReached &&
                  !fixedRows.has(index) &&
                  !solution.choices.has(index) &&
                  row.choices.some((choice) => selectedFamilies.has(choice.familyId)),
              },
            ]
          : [],
      );
      const selectedCount = slots.filter((slot) => slot.selected !== null).length;
      return {
        audience,
        selectedCount,
        targetCount: 3 as const,
        complete: selectedCount === 3,
        slots,
      };
    }),
  };
}
