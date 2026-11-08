import { describe, expect, it } from "vitest";

import { RequestContextResolver } from "../request-context/request-context-resolver";
import {
  PERSONAL_FORTUNE_ALGORITHM_VERSION,
  PersonalFortuneService,
  personalFortuneEnabledFromEnvironment,
} from "./personal-fortune.service";

function contextAt(instant: string) {
  return new RequestContextResolver({ now: () => new Date(instant) }).resolve();
}

const validInput = {
  birthDate: "1995-08-17",
  birthHour: 9,
  gender: "unspecified" as const,
};

describe("personalFortuneEnabledFromEnvironment", () => {
  it("is disabled unless the explicit true flag is present", () => {
    expect(personalFortuneEnabledFromEnvironment({})).toBe(false);
    expect(personalFortuneEnabledFromEnvironment({ FIVE_PERSONAL_FORTUNE_ENABLED: "true" })).toBe(
      true,
    );
    expect(personalFortuneEnabledFromEnvironment({ FIVE_PERSONAL_FORTUNE_ENABLED: "1" })).toBe(
      false,
    );
  });
});

describe("PersonalFortuneService", () => {
  it("returns a disabled result without exposing birth data", () => {
    const result = new PersonalFortuneService({ enabled: false }).evaluate({
      ...validInput,
      fortuneDate: "2026-11-08",
      requestContext: contextAt("2026-11-08T12:00:00+08:00"),
    });

    expect(result).toMatchObject({
      algorithmVersion: PERSONAL_FORTUNE_ALGORITHM_VERSION,
      fortuneDate: "2026-11-08",
      public: false,
      reason: "feature_disabled",
      score: null,
      status: "disabled",
    });
    expect(JSON.stringify(result)).not.toContain(validInput.birthDate);
    expect(JSON.stringify(result)).not.toContain(String(validInput.birthHour));
  });

  it("follows the canonical 23:00 request-context boundary", () => {
    const requestContext = contextAt("2026-11-08T23:00:00+08:00");
    const result = new PersonalFortuneService({ enabled: true }).evaluate({
      ...validInput,
      fortuneDate: requestContext.fortuneDate,
      requestContext,
    });

    expect(requestContext.fortuneDate).toBe("2026-11-09");
    expect(result).toMatchObject({
      fortuneDate: "2026-11-09",
      reason: "calculation_pending_validation",
      status: "experimental",
    });
    expect(result.facts).toMatchObject({ calendarRuleVersion: "fortune-date-23h-v1" });
  });

  it("does not default an unknown birth hour to noon", () => {
    const result = new PersonalFortuneService({ enabled: true }).evaluate({
      ...validInput,
      birthHour: null,
      fortuneDate: "2026-11-08",
      requestContext: contextAt("2026-11-08T12:00:00+08:00"),
    });

    expect(result).toMatchObject({
      reason: "birth_hour_required",
      score: null,
      status: "unavailable",
    });
  });

  it("fails closed when the requested date disagrees with the canonical context", () => {
    const result = new PersonalFortuneService({ enabled: true }).evaluate({
      ...validInput,
      fortuneDate: "2026-11-08",
      requestContext: contextAt("2026-11-08T23:00:00+08:00"),
    });

    expect(result).toMatchObject({
      fortuneDate: "2026-11-09",
      reason: "request_context_mismatch",
      status: "unavailable",
    });
  });
});
