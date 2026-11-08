import type { components } from "@five/api-contract";
import { isDayColorBasisDecision } from "@five/api-contract/runtime";
import { CalendarRuleEngine, type FiveElement } from "./calendar-rule-engine";
import { FIVE_ELEMENT_PRESENTATION } from "./five-element-presentation";
import { resolveFiveElementTiers } from "./five-element-relations";

export type DayColorBasisDecision = components["schemas"]["DayColorBasisDecision"];

/** Original calendar facts remain date-derived; only the color relationship
 * input can come from a recorded decision for this same date. */
export function resolveDayColorBasis(fortuneDate: string, decision?: DayColorBasisDecision) {
  const original = new CalendarRuleEngine().evaluate(fortuneDate);
  if (
    decision !== undefined &&
    (!isDayColorBasisDecision(decision) ||
      decision.fortuneDate !== fortuneDate ||
      decision.originalElement !== original.dayElement)
  )
    return null;
  const element: FiveElement = decision?.element ?? original.dayElement;
  return {
    originalElement: original.dayElement,
    element,
    tiers: decision === undefined ? original.tiers : resolveFiveElementTiers(element),
  };
}

export function publicColorBasis(
  decision: DayColorBasisDecision,
): components["schemas"]["PublicColorBasis"] {
  return {
    mode: decision.mode,
    element: decision.element,
    elementLabel: FIVE_ELEMENT_PRESENTATION[decision.element].label,
  };
}
