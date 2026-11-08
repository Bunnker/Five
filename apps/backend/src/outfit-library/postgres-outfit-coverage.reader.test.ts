import type { PoolClient } from "pg";
import { describe, expect, it, vi } from "vitest";

import { resolveDayColorBasis, type DayColorBasisDecision } from "../calendar/day-color-basis";
import { StructuredDailyContentGenerator } from "../content-production/structured-daily-content.generator";
import { readOutfitCoverageCatalogueSnapshot } from "./postgres-outfit-coverage.reader";

describe("outfit coverage color basis source", () => {
  it("keeps the active manual snapshot ahead of an unrelated automatic production draft", async () => {
    const fortuneDate = "2026-11-07";
    const original = resolveDayColorBasis(fortuneDate);
    if (original === null) throw new Error("Missing calendar fixture");
    const manualElement = original.originalElement === "wood" ? "water" : "wood";
    const decision: DayColorBasisDecision = {
      decisionId: "coverage-active-manual-decision",
      fortuneDate,
      originalElement: original.originalElement,
      element: manualElement,
      mode: "manual",
      actorId: "synthetic-coverage-reviewer",
      reason: "Synthetic active-content precedence fixture",
      changedAt: "2026-11-06T01:00:00.000Z",
    };
    const generator = new StructuredDailyContentGenerator();
    const query = vi
      .fn()
      .mockResolvedValueOnce({ rows: [] })
      .mockResolvedValueOnce({ rows: [] })
      .mockResolvedValueOnce({ rows: [] })
      .mockResolvedValueOnce({
        rows: [
          {
            fortune_date: fortuneDate,
            correction_draft_id: null,
            correction_modules: null,
            production_draft_id: "unrelated-automatic-production-draft",
            production_modules: generator.generate(fortuneDate),
            active_draft_id: "active-manual-draft",
            active_modules: generator.generate(fortuneDate, decision),
          },
        ],
      });
    const client = { query } as unknown as PoolClient;
    const catalogue = await readOutfitCoverageCatalogueSnapshot(client, [fortuneDate]);
    expect(catalogue.days).toEqual([
      {
        fortuneDate,
        colorBasisElement: manualElement,
        colorBasisSource: "active_content",
        colorBasisDecisionId: decision.decisionId,
        draftId: "active-manual-draft",
      },
    ]);
  });
});
