import {
  CalendarRuleEngine,
  type CalendarTierAnswer,
  type FiveElement,
} from "./calendar-rule-engine";
export type { FiveElement, TierCode, CalendarTierAnswer } from "./calendar-rule-engine";

/** These verified inputs adapt the frozen date-only interface to element-based
 * callers. The kernel's source fingerprint is part of the fixed-answer record,
 * so its private rule function cannot be moved without a new rule version.
 * No relationship table is copied here: every answer still comes from that
 * kernel, and the requested element is checked before returning it. */
const ELEMENT_REFERENCE_DATES: Readonly<Record<FiveElement, string>> = {
  wood: "2026-01-04",
  fire: "2026-01-07",
  earth: "2026-01-03",
  metal: "2026-01-10",
  water: "2026-01-01",
};

export function resolveFiveElementTiers(element: FiveElement): CalendarTierAnswer[] {
  const answer = new CalendarRuleEngine().evaluate(ELEMENT_REFERENCE_DATES[element]);
  if (answer.dayElement !== element) {
    throw new Error("The calendar reference does not match the requested color basis");
  }
  return answer.tiers;
}
