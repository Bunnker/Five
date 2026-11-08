import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it, vi } from "vitest";
import type { components } from "@five/api-contract";
import type { BinaryImageAssetStore } from "../daily-images/local-binary-image-asset.store";
import { OutfitImageIntake, type OutfitImageIntakeStore } from "./outfit-image-intake";

const fixtures = JSON.parse(
  readFileSync(resolve(process.cwd(), "../../docs/api/examples/outfit-library.json"), "utf8"),
) as Record<string, { example: { value: unknown } }>;
const metadata = fixtures.imageUploadMetadata!.example
  .value as components["schemas"]["ImageAssetUploadMetadata"];
const png = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=",
  "base64",
);
const context = {
  actorId: "operator",
  requestId: "intake-test-request",
  occurredAt: "2026-09-11T08:00:00Z",
  idempotencyKey: "intake-test-upload-001",
};

function setup() {
  const save = vi.fn<OutfitImageIntakeStore["save"]>(async (input) => ({
    kind: "ok",
    value: { asset: input.asset, previewUrl: "/preview", reused: false },
  }));
  const put = vi.fn<BinaryImageAssetStore["put"]>(async (input) => ({
    storageKey: `${input.sha256.slice(0, 2)}/${input.sha256}.${input.extension}`,
  }));
  const service = new OutfitImageIntake(
    { save },
    { put, read: async () => null },
    () => "asset-intake-test",
  );
  return { service, save, put };
}

describe("standalone library intake", () => {
  it("inspects real bytes and records a pending asset without inventing a date or classification", async () => {
    const { service, save } = setup();
    const result = await service.upload({
      bytes: png,
      declaredMediaType: "image/png",
      metadata,
      context,
    });
    expect(result.kind).toBe("ok");
    const input = save.mock.calls[0]![0];
    expect(input.asset).toMatchObject({
      width: 1,
      height: 1,
      mediaType: "image/png",
      reviewStatus: "pending",
      rightsStatus: "pending",
      manualReview: null,
    });
    expect(input.asset).not.toHaveProperty("fortuneDate");
    expect(input).not.toHaveProperty("draftId");
    expect(input.metadata).toEqual(metadata);
  });
  it("rejects corrupt, oversized and disguised files before writing bytes or a receipt", async () => {
    const { service, put, save } = setup();
    for (const [bytes, media, code] of [
      [Buffer.from("not an image"), "image/png", "invalid"],
      [png, "image/jpeg", "media_type_mismatch"],
      [Buffer.alloc(8 * 1024 * 1024 + 1), "image/png", "too_large"],
      [png, "text/html", "unsupported_media_type"],
    ] as const) {
      expect(await service.upload({ bytes, declaredMediaType: media, metadata, context })).toEqual({
        kind: "file_error",
        code,
      });
    }
    expect(put).not.toHaveBeenCalled();
    expect(save).not.toHaveBeenCalled();
  });
  it("rejects invalid provenance or request identity without storage side effects", async () => {
    const { service, put, save } = setup();
    expect(
      await service.upload({
        bytes: png,
        declaredMediaType: "image/png",
        metadata: { ...metadata, sourceType: "unknown" },
        context,
      }),
    ).toEqual({ kind: "invalid_metadata" });
    expect(
      await service.upload({
        bytes: png,
        declaredMediaType: "image/png",
        metadata,
        context: { ...context, idempotencyKey: "short" },
      }),
    ).toEqual({ kind: "invalid_metadata" });
    expect(put).not.toHaveBeenCalled();
    expect(save).not.toHaveBeenCalled();
  });
});
