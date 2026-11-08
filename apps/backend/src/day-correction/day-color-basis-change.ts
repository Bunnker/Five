import type { components } from "@five/api-contract";
import { resolveDayColorBasis, type DayColorBasisDecision } from "../calendar/day-color-basis";
import { StructuredDailyContentGenerator } from "../content-production/structured-daily-content.generator";
import {
  imageMatchesElementFilters,
  planDateReasons,
} from "../outfit-library/outfit-library.rules";

type Modules = components["schemas"]["DraftModules"];
type Slot = components["schemas"]["DailyImageSlot"];
export type ColorBasisSelection = {
  imageSlot: Slot;
  plan: components["schemas"]["OutfitPlanDefinition"] | null;
  profile: components["schemas"]["OutfitImageProfileVersion"] | null;
};

/** Produces one coherent draft change; the adapter persists it together with
 * reservation and job invalidation. Actual garments are never recolored. */
export function prepareDayColorBasisChange(input: {
  fortuneDate: string;
  modules: Modules;
  decision: DayColorBasisDecision;
  selections: readonly ColorBasisSelection[];
}): { kind: "ready"; modules: Modules; invalidatedImageSlots: Slot[] } | { kind: "invalid_state" } {
  const original = input.modules.calendar_algorithm;
  const oldCopy = input.modules.copy_and_formula;
  if (original === null || oldCopy === null) return { kind: "invalid_state" };
  const previous = resolveDayColorBasis(input.fortuneDate, original.colorBasis);
  const next = resolveDayColorBasis(input.fortuneDate, input.decision);
  if (previous === null || next === null || original.calendar.dayElement !== next.originalElement)
    return { kind: "invalid_state" };
  const changed = previous.element !== next.element;
  const selections = new Map(input.selections.map((selection) => [selection.imageSlot, selection]));
  for (const look of input.modules.visual_and_rights?.looks ?? [])
    if (!selections.has(look.imageSlot))
      selections.set(look.imageSlot, { imageSlot: look.imageSlot, plan: null, profile: null });
  const invalidatedImageSlots = changed
    ? [...selections.values()]
        .filter(
          ({ imageSlot, plan, profile }) =>
            plan === null ||
            planDateReasons(plan, input.fortuneDate, imageSlot, next.element).length > 0 ||
            (profile !== null && !imageMatchesElementFilters(profile, next.element, imageSlot)),
        )
        .map(({ imageSlot }) => imageSlot)
    : [];

  const modules = structuredClone(input.modules);
  const generated = new StructuredDailyContentGenerator().generate(
    input.fortuneDate,
    input.decision,
  );
  if (generated.calendar_algorithm === null || generated.copy_and_formula === null)
    throw new Error("Structured color basis generation did not produce its required modules");
  modules.calendar_algorithm = {
    ...structuredClone(original),
    colorBasis: structuredClone(input.decision),
    tiers: structuredClone(changed ? generated.calendar_algorithm.tiers : original.tiers),
  };
  modules.copy_and_formula = {
    ...structuredClone(changed ? generated.copy_and_formula : oldCopy),
    balanceSuggestion: structuredClone(oldCopy.balanceSuggestion),
    basis: { ...structuredClone(oldCopy.basis), steps: generated.copy_and_formula.basis.steps },
    share: {
      ...structuredClone(oldCopy.share),
      copyText: generated.copy_and_formula.share.copyText,
      summaryText: generated.copy_and_formula.share.summaryText,
    },
  };
  if (changed) {
    // Recompose retained, proven selections from their immutable plans after
    // stale slot selections have been removed in the same transaction.
    modules.visual_and_rights = null;
    modules.poster_consistency = null;
  }
  return { kind: "ready", modules, invalidatedImageSlots };
}
