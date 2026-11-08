import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import type { components } from "@five/api-contract";
import { afterEach, expect, it, vi } from "vitest";
import { outfitLibraryApi } from "./outfit-library-api";

const fixtures = JSON.parse(
  readFileSync(resolve(process.cwd(), "../../docs/api/examples/outfit-library.json"), "utf8"),
) as Record<string, { example: { value: unknown } }>;
const metadata = fixtures.imageUploadMetadata!.example
  .value as components["schemas"]["ImageAssetUploadMetadata"];
const options = { csrfToken: "csrf-fixture", key: "image-upload-intent-0001" };
afterEach(() => vi.unstubAllGlobals());
function response(data: unknown, status: number) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      "Content-Type": "application/json",
      "Cache-Control": "no-store",
      "X-Request-Id": "image-upload-response-001",
      ETag: '"outfit-selection:1"',
    },
  });
}
it.each([
  [201, "imageUploadNew"],
  [200, "imageUploadExisting"],
] as const)(
  "accepts the documented %s upload receipt without a date or slot",
  async (status, name) => {
    const fetchMock = vi.fn<typeof fetch>(async () =>
      response(fixtures[name]!.example.value, status),
    );
    vi.stubGlobal("fetch", fetchMock);
    const result = await outfitLibraryApi.uploadImage(
      new File(["test-bytes"], "outfit.png", { type: "image/png" }),
      metadata,
      options,
    );
    expect(result.ok).toBe(true);
    expect(result.ok && result.data).toEqual(fixtures[name]!.example.value);
    expect(fetchMock).toHaveBeenCalledWith(
      "/admin/api/v1/outfit-images",
      expect.objectContaining({ method: "POST", credentials: "same-origin", cache: "no-store" }),
    );
    const init = fetchMock.mock.calls[0]![1]!;
    const body = init.body as FormData;
    expect([...body.keys()]).toEqual(["file", "metadata"]);
    expect(body.get("metadata")).toBe(JSON.stringify(metadata));
    expect(init.headers).toMatchObject({
      "Idempotency-Key": options.key,
      "X-CSRF-Token": options.csrfToken,
    });
    expect(init.headers).not.toHaveProperty("Content-Type");
  },
);
it("does not accept an undocumented success status or malformed receipt", async () => {
  vi.stubGlobal(
    "fetch",
    vi
      .fn()
      .mockResolvedValueOnce(response(fixtures.imageUploadNew!.example.value, 202))
      .mockResolvedValueOnce(response({ reused: "false" }, 201)),
  );
  const file = new File(["bytes"], "outfit.png");
  expect((await outfitLibraryApi.uploadImage(file, metadata, options)).ok).toBe(false);
  expect((await outfitLibraryApi.uploadImage(file, metadata, options)).ok).toBe(false);
});

it("carries the channel code in the candidate query and the audience object in the selection body", async () => {
  const audience = { code: "adult_men", label: "成年男性" } as const;
  const selection = structuredClone(
    fixtures.selection!.example.value,
  ) as components["schemas"]["DayOutfitSelection"];
  selection.audience = audience;
  const selected = structuredClone(
    fixtures.selectionResult!.example.value,
  ) as components["schemas"]["DayOutfitSelectionResult"];
  selected.use.audience = audience;
  const fetcher = vi
    .fn<typeof fetch>()
    .mockResolvedValueOnce(response(selection, 200))
    .mockResolvedValueOnce(response(selected, 200));
  vi.stubGlobal("fetch", fetcher);
  expect(
    (
      await outfitLibraryApi.daySelection(selection.correctionId, selection.imageSlot, {
        audience: audience.code,
        limit: 20,
      })
    ).ok,
  ).toBe(true);
  const payload = {
    audience,
    planVersion: selected.use.planVersion!,
    assetId: selected.use.assetId,
    allowRecentReuse: false,
    reason: "选用男装搭配",
  };
  expect(
    (
      await outfitLibraryApi.selectDay(selection.correctionId, selection.imageSlot, payload, {
        ...options,
        etag: '"outfit-selection:1"',
      })
    ).ok,
  ).toBe(true);
  expect(fetcher.mock.calls[0]![0]).toBe(
    `/admin/api/v1/day-corrections/${selection.correctionId}/outfits/${selection.imageSlot}?audience=adult_men&limit=20`,
  );
  expect(JSON.parse(fetcher.mock.calls[1]![1]!.body as string)).toEqual(payload);
});
