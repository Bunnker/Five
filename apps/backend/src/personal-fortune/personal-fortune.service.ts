import type { components } from "@five/api-contract";

import { CalendarRuleEngine } from "../calendar/calendar-rule-engine";
import { FIVE_ELEMENT_PRESENTATION } from "../calendar/five-element-presentation";

export const PERSONAL_FORTUNE_ALGORITHM_VERSION = "personal-bazi-experimental-v0" as const;
export const PERSONAL_FORTUNE_SERVICE = Symbol("PERSONAL_FORTUNE_SERVICE");

type RequestContext = components["schemas"]["RequestContext"];
type Gender = "male" | "female" | "unspecified";
type CanonicalRequestContext = Pick<
  RequestContext,
  "civilDate" | "crossedDayBoundary" | "dayBoundary" | "fortuneDate" | "shichen" | "timezone"
>;

export type PersonalFortuneReason =
  | "birth_hour_required"
  | "calculation_pending_validation"
  | "feature_disabled"
  | "invalid_birth_date"
  | "invalid_birth_hour"
  | "request_context_mismatch";

export type PersonalFortuneStatus = "disabled" | "experimental" | "unavailable";

export interface PersonalFortuneInput {
  readonly birthDate: string;
  readonly birthHour: number | null;
  readonly gender: Gender;
  readonly fortuneDate: string;
  readonly requestContext: CanonicalRequestContext;
}

export interface PersonalFortuneFacts {
  readonly calendarRuleVersion: string;
  readonly dayBranch: string;
  readonly dayElement: string;
  readonly dayElementLabel: string;
  readonly ganzhiDay: string;
}

export interface PersonalFortuneResult {
  readonly algorithmVersion: typeof PERSONAL_FORTUNE_ALGORITHM_VERSION;
  readonly facts?: PersonalFortuneFacts;
  readonly fortuneDate: string;
  readonly public: false;
  readonly reason: PersonalFortuneReason;
  readonly requestContext: CanonicalRequestContext;
  readonly score: null;
  readonly status: PersonalFortuneStatus;
}

export interface PersonalFortuneConfiguration {
  readonly enabled: boolean;
}

export function personalFortuneEnabledFromEnvironment(environment: NodeJS.ProcessEnv): boolean {
  return environment.FIVE_PERSONAL_FORTUNE_ENABLED === "true";
}

function validDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/u.test(value)) return false;
  const parsed = new Date(`${value}T00:00:00.000Z`);
  return Number.isFinite(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
}

function resultBase(
  requestContext: CanonicalRequestContext,
  reason: PersonalFortuneReason,
  status: PersonalFortuneStatus,
): PersonalFortuneResult {
  return {
    algorithmVersion: PERSONAL_FORTUNE_ALGORITHM_VERSION,
    fortuneDate: requestContext.fortuneDate,
    public: false,
    reason,
    requestContext,
    score: null,
    status,
  };
}

function canonicalContextMatches(input: PersonalFortuneInput): boolean {
  return (
    input.requestContext.timezone === "Asia/Shanghai" &&
    input.requestContext.dayBoundary === "23:00" &&
    input.requestContext.fortuneDate === input.fortuneDate
  );
}

/**
 * Experimental personal seam. It accepts the supplied algorithm's input shape,
 * but intentionally stops before scoring until the calendar and scoring rules
 * have been calibrated. Public callers have no route to this service.
 */
export class PersonalFortuneService {
  constructor(
    private readonly configuration: PersonalFortuneConfiguration,
    private readonly calendar = new CalendarRuleEngine(),
  ) {}

  evaluate(input: PersonalFortuneInput): PersonalFortuneResult {
    if (!this.configuration.enabled) {
      return resultBase(input.requestContext, "feature_disabled", "disabled");
    }

    if (!canonicalContextMatches(input)) {
      return resultBase(input.requestContext, "request_context_mismatch", "unavailable");
    }

    if (!validDate(input.birthDate)) {
      return resultBase(input.requestContext, "invalid_birth_date", "unavailable");
    }

    if (input.birthHour === null) {
      return resultBase(input.requestContext, "birth_hour_required", "unavailable");
    }

    if (!Number.isInteger(input.birthHour) || input.birthHour < 0 || input.birthHour > 23) {
      return resultBase(input.requestContext, "invalid_birth_hour", "unavailable");
    }

    const day = this.calendar.evaluate(input.fortuneDate);
    return {
      ...resultBase(input.requestContext, "calculation_pending_validation", "experimental"),
      facts: {
        calendarRuleVersion: day.calendarRuleVersion,
        dayBranch: day.dayBranch,
        dayElement: day.dayElement,
        dayElementLabel: FIVE_ELEMENT_PRESENTATION[day.dayElement].label,
        ganzhiDay: day.ganzhiDay,
      },
    };
  }
}
