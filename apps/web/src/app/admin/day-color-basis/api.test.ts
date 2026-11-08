import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { CorrectionSession } from "../admin-day-image-adapter";
import { dayColorBasisApi, type ColorBasisChangeResult } from "./api";

const example = JSON.parse(
  readFileSync(resolve(process.cwd(), "../../docs/api/examples/day-color-basis.json"), "utf8"),
) as {
  before: CorrectionSession;
  change: { result: ColorBasisChangeResult; etag: string };
};
afterEach(() => vi.unstubAllGlobals());
describe("color basis command response", () => {
  it.each(["valid", "other_date", "other_draft", "wrong_revision", "decision_date"])(
    "checks %s against the submitted working copy",
    async (kind) => {
      const body = structuredClone(example.change.result);
      if (kind === "other_date") body.fortuneDate = "2026-09-19";
      if (kind === "other_draft") body.draftId = "another-draft";
      if (kind === "wrong_revision") body.draftRevision += 1;
      if (kind === "decision_date") body.decision.fortuneDate = "2026-09-19";
      const fetch = vi.fn(
        async () =>
          new Response(JSON.stringify(body), {
            status: 200,
            headers: {
              "Content-Type": "application/json",
              "Cache-Control": "no-store",
              "X-Request-Id": "basis-response-fixture",
              ETag: example.change.etag,
            },
          }),
      );
      vi.stubGlobal("fetch", fetch);
      const result = await dayColorBasisApi.save(
        example.before,
        { mode: "manual", element: "wood", reason: "调整" },
        "fixture-csrf",
        "basis-fixture-key",
      );
      expect(result.ok).toBe(kind === "valid");
      expect(fetch.mock.calls[0]).toBeDefined();
    },
  );
});
