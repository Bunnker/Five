import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { adminApi, type ContentDraft, type DayCorrectionWorkingCopy } from "./admin-api";
import { correctionPreview } from "./admin-correction-preview";

const fixture = JSON.parse(
  readFileSync(resolve(process.cwd(), "../../docs/api/examples/admin-draft-preview.json"), "utf8"),
) as { draft: ContentDraft; preview: NonNullable<DayCorrectionWorkingCopy["preview"]> };

function workingCopy(): DayCorrectionWorkingCopy {
  return {
    applyMode: null,
    baselineActiveContentVersion: null,
    correctionId: "correction-preview-contract",
    correctionRevision: 1,
    createdAt: fixture.draft.createdAt,
    draftId: fixture.draft.draftId,
    draftRevision: fixture.draft.draftRevision,
    fortuneDate: fixture.draft.fortuneDate,
    modules: structuredClone(fixture.draft.modules),
    preview: structuredClone(fixture.preview),
    sourceContentVersion: null,
    status: "open",
    submittedContentVersion: null,
    updatedAt: fixture.draft.updatedAt,
  };
}

function serve(copy: DayCorrectionWorkingCopy) {
  vi.stubGlobal(
    "fetch",
    vi.fn().mockResolvedValue(
      new Response(JSON.stringify(copy), {
        headers: {
          "Content-Type": "application/json",
          "Cache-Control": "no-store",
          "X-Request-Id": "preview-contract-test",
          ETag: '"preview-snapshot"',
        },
      }),
    ),
  );
}
afterEach(() => vi.unstubAllGlobals());

describe("authenticated working-copy preview", () => {
  it("reads the actual image/formula association through the public view parser", async () => {
    const copy = workingCopy();
    // The selected formula is last in the server fixture, not at the image index.
    expect(copy.preview!.content!.outfitFormulas.at(-1)!.formulaId).toBe("formula-picked");
    serve(copy);
    const response = await adminApi.getDayCorrection(copy.correctionId);
    expect(response.ok).toBe(true);
    if (!response.ok) throw new Error("Rejected preview fixture");
    const view = correctionPreview(response.data);
    expect(view?.imagePreviewSection.cards[0]).toMatchObject({
      formulaId: "formula-picked",
      title: "新选通勤方案",
      assetId: "example-required_primary",
    });
    expect(
      view?.outfitPreviewSection.cards.some((card) => card.formulaId === "formula-picked"),
    ).toBe(true);
    expect(view?.nextSteps).toBeDefined();
    expect(view?.share).toBeDefined();
    expect(view?.requestContext).toEqual({
      civilDate: copy.preview!.requestContext.civilDate,
      fortuneDate: copy.preview!.requestContext.fortuneDate,
      crossedDayBoundary: copy.preview!.requestContext.crossedDayBoundary,
      responseGeneratedAt: copy.preview!.requestContext.responseGeneratedAt,
      shichen: copy.preview!.requestContext.shichen,
    });
  });

  it.each(["draftId", "draftRevision", "fortuneDate"] as const)(
    "rejects preview bound to another %s",
    async (field) => {
      const copy = workingCopy();
      if (field === "draftId") copy.preview!.draftId = "another-draft";
      if (field === "draftRevision") copy.preview!.draftRevision += 1;
      if (field === "fortuneDate") copy.preview!.content!.fortuneDate = "2026-08-07";
      serve(copy);
      expect((await adminApi.getDayCorrection(copy.correctionId)).ok).toBe(false);
    },
  );

  it("keeps incomplete server content explicitly unpreviewable", async () => {
    const copy = workingCopy();
    copy.preview!.content = null;
    serve(copy);
    const result = await adminApi.getDayCorrection(copy.correctionId);
    expect(result.ok).toBe(true);
    if (!result.ok) throw new Error("Rejected incomplete preview");
    expect(correctionPreview(result.data)).toBeNull();
  });

  it("recognizes an older response without inventing a complete preview", () => {
    const copy = workingCopy();
    delete copy.preview;
    expect(correctionPreview(copy)).toBeUndefined();
  });
});
