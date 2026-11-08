import { createHash } from "node:crypto";
import type { components } from "@five/api-contract";
import { inspectOutfitProjection } from "../src/outfit-library/outfit-plan-projection";
import {
  inspectOutfitPlan,
  inspectOutfitTemplate,
  outfitHash,
  outfitPlanSignature,
  planDateReasons,
} from "../src/outfit-library/outfit-library.rules";
import { isOutfitSchema } from "../src/outfit-library/outfit-library.validation";
import { planDailyOutfitCoverage } from "../src/outfit-library/daily-outfit-coverage";
import type {
  OutfitUseEvidence,
  SelectableOutfitImage,
  SelectableOutfitPlan,
} from "../src/outfit-library/outfit-selection";

type PlanDefinition = components["schemas"]["OutfitPlanDefinition"];
type TemplateDefinition = components["schemas"]["OutfitTemplateDefinition"];
type Element = components["schemas"]["ElementCode"];
type Slot = components["schemas"]["DailyImageSlot"];
export type PlanningDate = { fortuneDate: string; colorBasisElement: Element };
const ELEMENTS: readonly Element[] = ["wood", "fire", "earth", "metal", "water"];
const SLOTS: readonly Slot[] = ["required_primary", "required_alternative", "optional"];
const PLANNING_TIME = "2000-01-01T00:00:00.000Z";

export type V2Plan = {
  planRef: string;
  templateRef: string;
  definition: PlanDefinition;
  ageBand: "18–35" | "35+" | null;
  lineageAction: "retained" | "replacement" | "new";
  sourcePlanRefs: string[];
};
export type ValidatedV2Draft = {
  batchId: string;
  plans: V2Plan[];
  templates: Map<string, TemplateDefinition>;
};

function record(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
function string(value: unknown): value is string {
  return typeof value === "string" && value.trim().length > 0;
}
export function validateMalePlanV2Draft(
  value: unknown,
  originals: ReadonlyMap<string, PlanDefinition>,
): ValidatedV2Draft {
  return validateOutfitPlanV2Draft(value, originals, "adult_men", "male-plan-v2-draft-v1");
}

export function validateFemalePlanV2Draft(
  value: unknown,
  originals: ReadonlyMap<string, PlanDefinition>,
): ValidatedV2Draft {
  return validateOutfitPlanV2Draft(value, originals, "adult_women", "female-plan-v2-draft-v1");
}

function validateOutfitPlanV2Draft(
  value: unknown,
  originals: ReadonlyMap<string, PlanDefinition>,
  audienceCode: "adult_men" | "adult_women",
  schemaVersion: string,
): ValidatedV2Draft {
  if (
    !record(value) ||
    value.schemaVersion !== schemaVersion ||
    !string(value.batchId) ||
    !Array.isArray(value.templates) ||
    !Array.isArray(value.plans)
  )
    throw new Error("V2 draft has an unsupported shape");
  if (value.plans.length !== 111) throw new Error("V2 must contain 111 current physical plans");
  const templates = new Map<string, TemplateDefinition>();
  for (const item of value.templates) {
    if (
      !record(item) ||
      !string(item.templateRef) ||
      !isOutfitSchema("OutfitTemplateDefinition", item.definition)
    )
      throw new Error("V2 template violates the current contract");
    if (templates.has(item.templateRef))
      throw new Error(`Duplicate template ref: ${item.templateRef}`);
    const problem = inspectOutfitTemplate(item.definition);
    if (problem !== null) throw new Error(`${item.templateRef}: ${problem}`);
    templates.set(item.templateRef, item.definition);
  }
  const refs = new Set<string>();
  const signatures = new Set<string>();
  const plans: V2Plan[] = [];
  for (const item of value.plans) {
    if (
      !record(item) ||
      !string(item.planRef) ||
      !string(item.templateRef) ||
      !isOutfitSchema("OutfitPlanDefinition", item.definition) ||
      (item.ageBand !== "18–35" &&
        item.ageBand !== "35+" &&
        !(
          audienceCode === "adult_women" &&
          item.lineageAction === "retained" &&
          item.ageBand === null
        )) ||
      (item.lineageAction !== "retained" &&
        item.lineageAction !== "replacement" &&
        item.lineageAction !== "new") ||
      !Array.isArray(item.sourcePlanRefs) ||
      !item.sourcePlanRefs.every(string)
    )
      throw new Error("V2 plan or its lineage violates the current contract");
    if (item.definition.audience.code !== audienceCode)
      throw new Error(`${item.planRef}: wrong audience`);
    const template = templates.get(item.templateRef);
    if (template === undefined) throw new Error(`${item.planRef}: missing template`);
    const problem =
      inspectOutfitPlan(item.definition, template) ?? inspectOutfitProjection(item.definition);
    if (problem !== null) throw new Error(`${item.planRef}: ${problem}`);
    const signature = outfitPlanSignature(item.definition);
    if (refs.has(item.planRef) || signatures.has(signature))
      throw new Error(`${item.planRef}: duplicate physical plan`);
    if (item.lineageAction === "retained") {
      const original = originals.get(item.planRef);
      if (original === undefined || outfitHash(original) !== outfitHash(item.definition))
        throw new Error(`${item.planRef}: retained evidence was changed`);
    } else if (originals.has(item.planRef))
      throw new Error(`${item.planRef}: revised plan reused an original ref`);
    const definition = item.definition;
    const usable = definition.applicableMonths.some((month) =>
      ELEMENTS.some((element) =>
        SLOTS.some(
          (slot) =>
            planDateReasons(definition, `2026-${String(month).padStart(2, "0")}-15`, slot, element)
              .length === 0,
        ),
      ),
    );
    if (!usable) throw new Error(`${item.planRef}: no valid month/basis/slot combination`);
    refs.add(item.planRef);
    signatures.add(signature);
    plans.push({
      planRef: item.planRef,
      templateRef: item.templateRef,
      definition: item.definition,
      ageBand: item.ageBand,
      lineageAction: item.lineageAction,
      sourcePlanRefs: item.sourcePlanRefs,
    });
  }
  return { batchId: value.batchId, templates, plans };
}

function id(kind: string, ref: string) {
  return `planning-${kind}-${createHash("sha256").update(ref).digest("hex").slice(0, 24)}`;
}

/** Hypothetical images exist only in this process. Nothing here is an upload,
 * gallery record, review decision, generated image, or business reservation. */
export function createHypotheticalV2Catalogue(draft: ValidatedV2Draft) {
  const plans: SelectableOutfitPlan[] = draft.plans.map((entry) => ({
    plan: {
      planVersion: id("plan", entry.planRef),
      templateVersion: id("template", entry.templateRef),
      definition: entry.definition,
      signature: outfitPlanSignature(entry.definition),
      createdAt: PLANNING_TIME,
    },
    enabled: true,
    selectedTemplateVersion: id("template", entry.templateRef),
  }));
  const refs = new Map(
    plans.map((entry, index) => [entry.plan.planVersion, draft.plans[index]!.planRef]),
  );
  const images: SelectableOutfitImage[] = plans.map(({ plan }) => ({
    sha256: createHash("sha256").update(`hypothetical:${plan.planVersion}`).digest("hex"),
    deliverable: true,
    image: {
      assetId: id("asset", plan.planVersion),
      revision: 1,
      previewUrl: `/planning-only/${plan.planVersion}`,
      profile: {
        revision: 1,
        confirmed: true,
        reuseEnabled: true,
        createdAt: PLANNING_TIME,
        definition: {
          planVersions: [plan.planVersion],
          parts: plan.definition.parts,
          scenario: plan.definition.scenario,
          applicableMonths: plan.definition.applicableMonths,
          weight: plan.definition.weight,
          composition: "full_body",
          imageGroupId: id("group", plan.planVersion),
          note: "Hypothetical planning identity. No real image exists or is approved by this simulation.",
        },
      },
      reuseEligibility: { eligible: true, reasons: [] },
      lastUsedDate: null,
      reservedDates: [],
    },
  }));
  return { plans, images, refs };
}

export function evaluateV2MonthlyStructure(draft: ValidatedV2Draft) {
  return Array.from({ length: 12 }, (_, i) => i + 1).flatMap((month) =>
    ELEMENTS.map((element) => {
      const eligible = SLOTS.map((slot) =>
        draft.plans.filter(
          (entry) =>
            planDateReasons(
              entry.definition,
              `2026-${String(month).padStart(2, "0")}-15`,
              slot,
              element,
            ).length === 0,
        ),
      );
      const triples = eligible[0]!.some((primary) =>
        eligible[1]!.some(
          (alternative) =>
            alternative.planRef !== primary.planRef &&
            eligible[2]!.some(
              (optional) =>
                optional.planRef !== primary.planRef && optional.planRef !== alternative.planRef,
            ),
        ),
      );
      return {
        month,
        element,
        eligibleCounts: eligible.map((items) => items.length),
        distinctTriple: triples,
      };
    }),
  );
}

export function simulateV2ProductionPlanner(
  draft: ValidatedV2Draft,
  dates: readonly PlanningDate[],
  audienceCode: "adult_men" | "adult_women" = "adult_men",
  initialHistory: readonly OutfitUseEvidence[] = [],
) {
  const catalogue = createHypotheticalV2Catalogue(draft);
  const uses: OutfitUseEvidence[] = [...initialHistory];
  const days = dates.map((date) => {
    const result = planDailyOutfitCoverage({ ...catalogue, ...date, uses });
    const men = result.channels.find((channel) => channel.audience.code === audienceCode)!;
    const selections = men.slots.flatMap((slot) =>
      slot.selected === null ? [] : [{ slot: slot.imageSlot, candidate: slot.selected }],
    );
    const familyIds = selections.map(({ candidate }) => candidate.plan.definition.familyId);
    for (const { candidate, slot } of selections) {
      const image = catalogue.images.find((image) => image.image.assetId === candidate.assetId)!;
      uses.push({
        signature: candidate.plan.signature,
        familyId: candidate.plan.definition.familyId,
        imageGroupId: image.image.profile!.definition.imageGroupId,
        sha256: image.sha256,
        use: {
          useId: id("use", `${date.fortuneDate}:${slot}`),
          revision: 1,
          fortuneDate: date.fortuneDate,
          draftId: id("draft", date.fortuneDate),
          imageSlot: slot,
          audience: {
            code: audienceCode,
            label: audienceCode === "adult_men" ? "成年男性" : "成年女性",
          },
          planVersion: candidate.plan.planVersion,
          assetId: candidate.assetId,
          profileRevision: 1,
          contentVersion: null,
          origin: "library",
          status: "reserved",
          reason: "Capacity simulation only; no business write",
          createdAt: PLANNING_TIME,
          updatedAt: PLANNING_TIME,
          usedAt: null,
        },
      });
    }
    return {
      ...date,
      selectedCount: men.selectedCount,
      searchComplete: result.searchComplete,
      sameDayFamilyCount: new Set(familyIds).size,
      selections: selections.map(({ slot, candidate }) => ({
        imageSlot: slot,
        planRef: catalogue.refs.get(candidate.plan.planVersion)!,
      })),
      gaps: men.slots
        .filter((slot) => slot.selected === null)
        .map((slot) => ({ imageSlot: slot.imageSlot, reasons: slot.reasons })),
    };
  });
  return {
    mode:
      initialHistory.length === 0
        ? "hypothetical_images_sequential_production_planner_empty_initial_history"
        : "hypothetical_images_sequential_production_planner_with_recorded_history",
    initialHistoryRecords: initialHistory.length,
    actualImagesExist: false,
    businessWrites: false,
    completeDays: days.filter((day) => day.selectedCount === 3).length,
    selectedSlots: days.reduce((sum, day) => sum + day.selectedCount, 0),
    targetSlots: dates.length * 3,
    sameDayFamilyRepeats: days
      .filter((day) => day.sameDayFamilyCount < day.selectedCount)
      .map((day) => day.fortuneDate),
    days,
  };
}
