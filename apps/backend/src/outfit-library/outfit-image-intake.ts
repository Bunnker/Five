import { randomUUID } from "node:crypto";
import type { components } from "@five/api-contract";
import { isImageAssetUploadMetadata } from "@five/api-contract/runtime";
import { CONTENT_LIFECYCLE_IDEMPOTENCY_KEY_PATTERN } from "../content-lifecycle/content-lifecycle.values";
import { ImageFileError, inspectImageFile } from "../daily-images/image-file";
import type { BinaryImageAssetStore } from "../daily-images/local-binary-image-asset.store";
import { outfitHash } from "./outfit-library.rules";
import type { LibraryWriteContext } from "./outfit-library.types";

export type OutfitImageUploadResult = components["schemas"]["OutfitImageUploadResult"];
type Metadata = components["schemas"]["ImageAssetUploadMetadata"];
export type ImageIntakeResult =
  | { kind: "ok"; value: OutfitImageUploadResult }
  | { kind: "idempotency_conflict" }
  | { kind: "invalid_metadata" }
  | { kind: "file_error"; code: ImageFileError["code"] };

export interface OutfitImageIntakeStore {
  save(input: {
    asset: components["schemas"]["AdminImageAsset"];
    storageKey: string;
    metadata: Metadata;
    requestHash: string;
    context: LibraryWriteContext;
  }): Promise<Extract<ImageIntakeResult, { kind: "ok" | "idempotency_conflict" }>>;
}

export class OutfitImageIntake {
  constructor(
    private readonly store: OutfitImageIntakeStore,
    private readonly binaryStore: BinaryImageAssetStore,
    private readonly nextAssetId: () => string = () => `asset-${randomUUID()}`,
  ) {}

  async upload(input: {
    bytes: Buffer;
    declaredMediaType: string;
    metadata: unknown;
    context: LibraryWriteContext;
  }): Promise<ImageIntakeResult> {
    if (
      !isImageAssetUploadMetadata(input.metadata) ||
      !CONTENT_LIFECYCLE_IDEMPOTENCY_KEY_PATTERN.test(input.context.idempotencyKey)
    )
      return { kind: "invalid_metadata" };
    let inspected: Awaited<ReturnType<typeof inspectImageFile>>;
    try {
      inspected = await inspectImageFile({
        bytes: input.bytes,
        declaredMediaType: input.declaredMediaType,
        maximumBytes: 8 * 1024 * 1024,
      });
    } catch (error) {
      return { kind: "file_error", code: error instanceof ImageFileError ? error.code : "invalid" };
    }
    // Content-addressed bytes can survive a failed DB transaction and are safe to
    // reuse. Never delete them on rollback: another upload may already refer to them.
    const binary = await this.binaryStore.put({
      bytes: input.bytes,
      extension: inspected.extension,
      sha256: inspected.sha256,
    });
    return this.store.save({
      context: input.context,
      requestHash: outfitHash({ metadata: input.metadata, sha256: inspected.sha256 }),
      metadata: input.metadata,
      storageKey: binary.storageKey,
      asset: {
        ...structuredClone(input.metadata),
        assetId: this.nextAssetId(),
        fileUrl: null,
        sha256: inspected.sha256,
        width: inspected.width,
        height: inspected.height,
        mediaType: inspected.mediaType,
        reviewStatus: "pending",
        rightsStatus: "pending",
        manualReview: null,
      },
    });
  }
}
