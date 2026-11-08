import { createHash, randomUUID } from "node:crypto";

import type { components } from "@five/api-contract";
import {
  isAdminDailyImageSet,
  isDraftImageAssetResult,
  isImageAssetReviewRequest,
  isImageAssetUploadMetadata,
  isWithdrawImageAssetRequest,
} from "@five/api-contract/runtime";

import type { ContentLifecycleStore } from "../content-lifecycle/content-lifecycle.store";
import { prepareImmediatePublicationModules } from "../content-lifecycle/immediate-publication-modules";
import { CONTENT_LIFECYCLE_IDEMPOTENCY_KEY_PATTERN } from "../content-lifecycle/content-lifecycle.values";
import type {
  DraftImageAssetResult,
  ImageAssetWithdrawalResult,
  ImageAssetReviewRequest,
  ImageAssetUploadMetadata,
  StoredDailyImageSet,
  StoredDraftImageAsset,
} from "./daily-image-asset.store";
import { projectDailyImageSet } from "./image-delivery-projection";
import { ImageFileError, inspectImageFile } from "./image-file";
import type { BinaryImageAssetStore } from "./local-binary-image-asset.store";
import {
  readImagePreview,
  type ImagePreviewStore,
  type ImagePreviewVariant,
} from "./image-previews";

type DraftImageAssetList = components["schemas"]["DraftImageAssetList"];
type ImageAudience = components["schemas"]["Audience"];

function audienceCode(audience: ImageAudience | undefined): string | null {
  return audience?.code ?? null;
}

function sameAudience(left: ImageAudience | undefined, right: ImageAudience | undefined): boolean {
  return audienceCode(left) === audienceCode(right);
}

export interface DailyImageAssetClock {
  now(): Date;
}

export interface DailyImageAssetIdentifiers {
  nextAssetId(): string;
  nextAuditEventId(): string;
  nextCachePurgeIntentId(): string;
  nextReviewId(): string;
  nextWithdrawalEventId(): string;
}

const SYSTEM_IDENTIFIERS: DailyImageAssetIdentifiers = {
  nextAssetId: () => `asset-${randomUUID()}`,
  nextAuditEventId: () => `audit-${randomUUID()}`,
  nextCachePurgeIntentId: () => `purge-${randomUUID()}`,
  nextReviewId: () => `image-review-${randomUUID()}`,
  nextWithdrawalEventId: () => `image-withdrawal-${randomUUID()}`,
};
const DEFAULT_UPLOAD_SELECTION_REASON = "人工上传时明确选入图片槽位。";

function canonical(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(canonical);
  if (typeof value !== "object" || value === null) return value;
  return Object.fromEntries(
    Object.entries(value)
      .sort(([left], [right]) => left.localeCompare(right))
      .map(([key, item]) => [key, canonical(item)]),
  );
}

function hash(value: unknown): string {
  return createHash("sha256")
    .update(JSON.stringify(canonical(value)))
    .digest("hex");
}

function validRevision(value: number): boolean {
  return Number.isSafeInteger(value) && value >= 1;
}

function validMetadata(value: unknown): value is ImageAssetUploadMetadata {
  return (
    isImageAssetUploadMetadata(value) &&
    value.rightsRecordIds.length > 0 &&
    value.sourceMaterialReferences.length > 0
  );
}

function previewUrl(assetId: string): string {
  return `/admin/api/v1/image-assets/${encodeURIComponent(assetId)}/preview`;
}

function normalizeDraftImageAssetResult(value: unknown): DraftImageAssetResult | null {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return null;
  const withSlot = "imageSlot" in value ? value : { ...value, imageSlot: null };
  const normalized =
    "selectedForSlot" in withSlot ? withSlot : { ...withSlot, selectedForSlot: false };
  return isDraftImageAssetResult(normalized) ? normalized : null;
}

function publicFileUrl(base: string, storageKey: string): string {
  return new URL(storageKey, base.endsWith("/") ? base : `${base}/`).toString();
}

function validatedPublicAssetBaseUrl(value: string | null): string | null {
  if (value === null) return null;
  let parsed: URL;
  try {
    parsed = new URL(value);
  } catch {
    throw new Error("FIVE_PUBLIC_ASSET_BASE_URL must be an absolute HTTPS URL");
  }
  if (
    parsed.protocol !== "https:" ||
    parsed.username !== "" ||
    parsed.password !== "" ||
    parsed.search !== "" ||
    parsed.hash !== ""
  ) {
    throw new Error(
      "FIVE_PUBLIC_ASSET_BASE_URL must be an absolute HTTPS URL without credentials, query, or fragment",
    );
  }
  return parsed.toString();
}

export type UploadDraftImageAssetResult =
  | { readonly kind: "existing" | "uploaded"; readonly result: DraftImageAssetResult }
  | { readonly kind: "not_found" | "invalid_state" | "invalid_metadata" }
  | { readonly currentRevision: number; readonly kind: "revision_mismatch" }
  | { readonly kind: "idempotency_conflict" }
  | { readonly code: ImageFileError["code"]; readonly kind: "file_error" };

export type ReviewDraftImageAssetResult =
  | { readonly kind: "existing" | "reviewed"; readonly result: DraftImageAssetResult }
  | { readonly kind: "not_found" | "invalid_state" | "invalid_review" | "review_locked" }
  | { readonly currentRevision: number; readonly kind: "revision_mismatch" }
  | { readonly kind: "idempotency_conflict" };

export type SelectDraftImageAssetResult =
  | { readonly kind: "existing" | "selected"; readonly result: DraftImageAssetResult }
  | { readonly kind: "not_found" | "invalid_state" | "invalid_argument" }
  | { readonly currentRevision: number; readonly kind: "revision_mismatch" }
  | { readonly kind: "idempotency_conflict" };

export type WithdrawVersionImageAssetResult =
  | { readonly kind: "existing" | "withdrawn"; readonly result: ImageAssetWithdrawalResult }
  | { readonly kind: "not_found" | "invalid_state" | "invalid_argument" }
  | { readonly kind: "withdrawal_blocked" }
  | { readonly kind: "active_version_asset_reference" }
  | { readonly kind: "active_version_mismatch" }
  | { readonly currentRevision: number; readonly kind: "revision_mismatch" }
  | { readonly kind: "idempotency_conflict" };

function requiredSlotsRemainAvailableAfterWithdrawal(
  imageSet: StoredDailyImageSet,
  sha256: string,
): boolean {
  const assetId = imageSet.assets.find((asset) => asset.sha256 === sha256)?.assetId;
  if (assetId === undefined) return true;
  const projected = projectDailyImageSet(imageSet, [
    {
      assetId,
      auditEventId: "prospective-withdrawal",
      reason: "prospective withdrawal safety check",
      withdrawalEventId: "prospective-withdrawal",
      withdrawnAt: "9999-12-31T23:59:59.999Z",
    },
  ]);
  return projected.slots
    .filter((slot) => slot.imageSlot !== "optional")
    .every((slot) => slot.deliveryStatus !== "unavailable");
}

export class DailyImageAssetService {
  private readonly assetBaseUrl: string | null;

  constructor(
    private readonly store: ContentLifecycleStore,
    private readonly binaryStore: BinaryImageAssetStore,
    private readonly clock: DailyImageAssetClock,
    private readonly identifiers: DailyImageAssetIdentifiers = SYSTEM_IDENTIFIERS,
    assetBaseUrl: string | null = null,
    private readonly previews?: ImagePreviewStore,
  ) {
    this.assetBaseUrl = validatedPublicAssetBaseUrl(assetBaseUrl);
  }

  async listDraftAssets(draftId: string): Promise<DraftImageAssetList | null> {
    const view = await this.store.readDraftImageAssetView(draftId);
    if (view === null) return null;
    return {
      draftId,
      draftRevision: view.draft.draftRevision,
      fortuneDate: view.draft.fortuneDate,
      items: view.candidates.map((candidate) => ({
        asset: candidate.asset,
        ...(candidate.audience === undefined
          ? {}
          : { audience: structuredClone(candidate.audience) }),
        imageSlot: candidate.imageSlot,
        previewUrl: previewUrl(candidate.asset.assetId),
        reviewLocked: candidate.reviewLocked,
        selectedForSlot: candidate.selectedForSlot,
      })),
    };
  }

  async uploadDraftAsset(input: {
    readonly actorId: string;
    readonly bytes: Buffer;
    readonly declaredMediaType: string;
    readonly draftId: string;
    readonly expectedDraftRevision: number;
    readonly idempotencyKey: string;
    readonly audience?: ImageAudience;
    readonly imageSlot: components["schemas"]["DailyImageSlot"] | null;
    readonly metadata: ImageAssetUploadMetadata;
    readonly materializeImmediateVisual?: boolean;
    readonly reason?: string;
    readonly requestId: string;
    readonly selectForSlot?: boolean;
  }): Promise<UploadDraftImageAssetResult> {
    if (
      !validRevision(input.expectedDraftRevision) ||
      !CONTENT_LIFECYCLE_IDEMPOTENCY_KEY_PATTERN.test(input.idempotencyKey) ||
      !validMetadata(input.metadata) ||
      (input.reason !== undefined &&
        (input.reason.trim().length < 1 || Array.from(input.reason).length > 500))
    ) {
      return { kind: "invalid_metadata" };
    }
    let inspected: Awaited<ReturnType<typeof inspectImageFile>>;
    try {
      inspected = await inspectImageFile({
        bytes: input.bytes,
        declaredMediaType: input.declaredMediaType,
        maximumBytes: 8 * 1024 * 1024,
      });
    } catch (error) {
      return error instanceof ImageFileError
        ? { code: error.code, kind: "file_error" }
        : { code: "invalid", kind: "file_error" };
    }
    const imageSlot = input.imageSlot ?? null;
    const audience = input.audience;
    const reason = input.reason ?? DEFAULT_UPLOAD_SELECTION_REASON;
    const audienceHash = audience === undefined ? {} : { audience };
    const requestHash = hash({
      draftId: input.draftId,
      expectedDraftRevision: input.expectedDraftRevision,
      imageSlot,
      ...audienceHash,
      metadata: input.metadata,
      materializeImmediateVisual: input.materializeImmediateVisual ?? false,
      reason,
      sha256: inspected.sha256,
    });
    const legacyReasonlessRequestHash = hash({
      draftId: input.draftId,
      expectedDraftRevision: input.expectedDraftRevision,
      imageSlot,
      ...audienceHash,
      metadata: input.metadata,
      sha256: inspected.sha256,
    });
    const legacyNullSlotRequestHash = hash({
      draftId: input.draftId,
      expectedDraftRevision: input.expectedDraftRevision,
      metadata: input.metadata,
      sha256: inspected.sha256,
    });
    return this.store.transaction(async (transaction) => {
      await transaction.lockIdempotency("image_upload", input.draftId, input.idempotencyKey);
      const prior = await transaction.findIdempotency(
        "image_upload",
        input.draftId,
        input.idempotencyKey,
      );
      if (prior !== null) {
        const response = normalizeDraftImageAssetResult(prior.response);
        const matchingRequest =
          prior.requestHash === requestHash ||
          (input.reason === undefined && prior.requestHash === legacyReasonlessRequestHash) ||
          (input.reason === undefined &&
            audience === undefined &&
            imageSlot === null &&
            prior.requestHash === legacyNullSlotRequestHash);
        return matchingRequest && response !== null
          ? { kind: "existing", result: response }
          : { kind: "idempotency_conflict" };
      }
      // New uploads must be explicitly assigned to a slot. `null` remains accepted
      // only above so a network retry can replay an idempotency record written by
      // the pre-slot API without creating another binary or candidate.
      if (imageSlot === null) return { kind: "invalid_metadata" } as const;
      const storedDraft = await transaction.findDraftForUpdate(input.draftId);
      if (storedDraft === null) return { kind: "not_found" } as const;
      if (storedDraft.submittedContentVersion !== null) return { kind: "invalid_state" } as const;
      if (storedDraft.draft.draftRevision !== input.expectedDraftRevision) {
        return {
          currentRevision: storedDraft.draft.draftRevision,
          kind: "revision_mismatch",
        } as const;
      }
      const storedBinary = await this.binaryStore.put({
        bytes: input.bytes,
        extension: inspected.extension,
        sha256: inspected.sha256,
      });
      const assetId = this.identifiers.nextAssetId();
      const now = this.clock.now().toISOString();
      const asset: StoredDraftImageAsset = {
        asset: {
          ...structuredClone(input.metadata),
          assetId,
          fileUrl: null,
          height: inspected.height,
          manualReview: null,
          mediaType: inspected.mediaType,
          reviewStatus: "pending",
          rightsStatus: "pending",
          sha256: inspected.sha256,
          width: inspected.width,
        },
        draftId: input.draftId,
        fortuneDate: storedDraft.draft.fortuneDate,
        imageSlot,
        ...(audience === undefined ? {} : { audience: structuredClone(audience) }),
        reviewLocked: false,
        selectionSource: null,
        selectedForSlot: false,
        storageKey: storedBinary.storageKey,
        uploadedAt: now,
      };
      const draftRevision = storedDraft.draft.draftRevision + 1;
      const result: DraftImageAssetResult = {
        asset: asset.asset,
        ...(audience === undefined ? {} : { audience: structuredClone(audience) }),
        draftId: input.draftId,
        draftRevision,
        fortuneDate: storedDraft.draft.fortuneDate,
        imageSlot,
        previewUrl: previewUrl(assetId),
        reviewLocked: asset.reviewLocked,
        selectedForSlot: imageSlot !== null && input.selectForSlot !== false,
      };
      await transaction.insertDraftImageAsset(asset);
      if (imageSlot !== null && input.selectForSlot !== false) {
        await transaction.selectDraftImageAssetForSlot({
          actorId: input.actorId,
          assetId,
          draftId: input.draftId,
          ...(audience === undefined ? {} : { audience: structuredClone(audience) }),
          imageSlot,
          reason,
          requestId: input.requestId,
          selectedAt: now,
          selectionSource: "manual_upload",
        });
      }
      const selectedCandidates = await transaction.listDraftImageAssets(input.draftId);
      const preparedModules =
        input.materializeImmediateVisual === true
          ? prepareImmediatePublicationModules(storedDraft.draft.modules, selectedCandidates)
          : null;
      await transaction.updateDraft({
        draft: {
          ...storedDraft.draft,
          draftRevision,
          modules: preparedModules ?? storedDraft.draft.modules,
          updatedAt: now,
        },
        submittedContentVersion: null,
      });
      await transaction.insertIdempotency({
        idempotencyKey: input.idempotencyKey,
        operation: "image_upload",
        requestHash,
        resourceId: input.draftId,
        response: result,
      });
      return { kind: "uploaded", result } as const;
    });
  }

  async selectDraftAssetForSlot(input: {
    readonly actorId: string;
    readonly assetId: string;
    readonly draftId: string;
    readonly expectedDraftRevision: number;
    readonly idempotencyKey: string;
    readonly audience?: ImageAudience;
    readonly imageSlot: components["schemas"]["DailyImageSlot"];
    readonly materializeImmediateVisual?: boolean;
    readonly reason: string;
    readonly requestId: string;
  }): Promise<SelectDraftImageAssetResult> {
    if (
      !validRevision(input.expectedDraftRevision) ||
      !CONTENT_LIFECYCLE_IDEMPOTENCY_KEY_PATTERN.test(input.idempotencyKey) ||
      input.reason.trim().length < 1 ||
      input.reason.length > 500
    ) {
      return { kind: "invalid_argument" };
    }
    const requestHash = hash({
      assetId: input.assetId,
      draftId: input.draftId,
      expectedDraftRevision: input.expectedDraftRevision,
      ...(input.audience === undefined ? {} : { audience: input.audience }),
      imageSlot: input.imageSlot,
      materializeImmediateVisual: input.materializeImmediateVisual ?? false,
      reason: input.reason,
    });
    return this.store.transaction(async (transaction) => {
      await transaction.lockIdempotency("image_selection", input.draftId, input.idempotencyKey);
      const prior = await transaction.findIdempotency(
        "image_selection",
        input.draftId,
        input.idempotencyKey,
      );
      if (prior !== null) {
        const response = normalizeDraftImageAssetResult(prior.response);
        return prior.requestHash === requestHash && response !== null
          ? { kind: "existing", result: response }
          : { kind: "idempotency_conflict" };
      }
      const storedDraft = await transaction.findDraftForUpdate(input.draftId);
      if (storedDraft === null) return { kind: "not_found" } as const;
      if (storedDraft.submittedContentVersion !== null) return { kind: "invalid_state" } as const;
      if (storedDraft.draft.draftRevision !== input.expectedDraftRevision) {
        return {
          currentRevision: storedDraft.draft.draftRevision,
          kind: "revision_mismatch",
        } as const;
      }
      const candidate = await transaction.findDraftImageAssetForUpdate(
        input.draftId,
        input.assetId,
      );
      if (
        candidate === null ||
        candidate.imageSlot !== input.imageSlot ||
        !sameAudience(candidate.audience, input.audience)
      ) {
        return { kind: "not_found" } as const;
      }
      const now = this.clock.now().toISOString();
      const changed =
        candidate.selectedForSlot === false || candidate.selectionSource !== "manual_selection";
      await transaction.selectDraftImageAssetForSlot({
        actorId: input.actorId,
        assetId: input.assetId,
        ...(input.audience === undefined ? {} : { audience: structuredClone(input.audience) }),
        draftId: input.draftId,
        imageSlot: input.imageSlot,
        reason: input.reason,
        requestId: input.requestId,
        selectedAt: now,
        selectionSource: "manual_selection",
      });
      const selectedCandidates = await transaction.listDraftImageAssets(input.draftId);
      const preparedModules =
        input.materializeImmediateVisual === true
          ? prepareImmediatePublicationModules(storedDraft.draft.modules, selectedCandidates)
          : null;
      const shouldUpdateDraft =
        changed ||
        (storedDraft.draft.modules.visual_and_rights === null && preparedModules !== null);
      const draftRevision = storedDraft.draft.draftRevision + (shouldUpdateDraft ? 1 : 0);
      if (shouldUpdateDraft) {
        await transaction.updateDraft({
          draft: {
            ...storedDraft.draft,
            draftRevision,
            modules: preparedModules ?? storedDraft.draft.modules,
            updatedAt: now,
          },
          submittedContentVersion: null,
        });
      }
      const result: DraftImageAssetResult = {
        asset: candidate.asset,
        ...(candidate.audience === undefined
          ? {}
          : { audience: structuredClone(candidate.audience) }),
        draftId: input.draftId,
        draftRevision,
        fortuneDate: storedDraft.draft.fortuneDate,
        imageSlot: input.imageSlot,
        previewUrl: previewUrl(candidate.asset.assetId),
        reviewLocked: candidate.reviewLocked,
        selectedForSlot: true,
      };
      await transaction.insertIdempotency({
        idempotencyKey: input.idempotencyKey,
        operation: "image_selection",
        requestHash,
        resourceId: input.draftId,
        response: result,
      });
      return { kind: "selected", result } as const;
    });
  }

  async reviewDraftAsset(input: {
    readonly actorId: string;
    readonly assetId: string;
    readonly draftId: string;
    readonly expectedDraftRevision: number;
    readonly idempotencyKey: string;
    readonly requestId: string;
    readonly review: ImageAssetReviewRequest;
  }): Promise<ReviewDraftImageAssetResult> {
    if (
      !validRevision(input.expectedDraftRevision) ||
      !CONTENT_LIFECYCLE_IDEMPOTENCY_KEY_PATTERN.test(input.idempotencyKey) ||
      !isImageAssetReviewRequest(input.review)
    ) {
      return { kind: "invalid_review" };
    }
    const requestHash = hash({
      assetId: input.assetId,
      draftId: input.draftId,
      expectedDraftRevision: input.expectedDraftRevision,
      review: input.review,
    });
    return this.store.transaction(async (transaction) => {
      await transaction.lockIdempotency("image_review", input.assetId, input.idempotencyKey);
      const prior = await transaction.findIdempotency(
        "image_review",
        input.assetId,
        input.idempotencyKey,
      );
      if (prior !== null) {
        const response = normalizeDraftImageAssetResult(prior.response);
        return prior.requestHash === requestHash && response !== null
          ? { kind: "existing", result: response }
          : { kind: "idempotency_conflict" };
      }
      const storedDraft = await transaction.findDraftForUpdate(input.draftId);
      if (storedDraft === null) return { kind: "not_found" } as const;
      if (storedDraft.submittedContentVersion !== null) return { kind: "invalid_state" } as const;
      if (storedDraft.draft.draftRevision !== input.expectedDraftRevision) {
        return {
          currentRevision: storedDraft.draft.draftRevision,
          kind: "revision_mismatch",
        } as const;
      }
      const candidate = await transaction.findDraftImageAssetForUpdate(
        input.draftId,
        input.assetId,
      );
      if (candidate === null) return { kind: "not_found" } as const;
      if (candidate.reviewLocked === true) return { kind: "review_locked" } as const;
      const approved = input.review.decision === "approved";
      if (
        approved &&
        (input.review.rightsStatus !== "cleared" ||
          (candidate.asset.sourceType === "ai_generated"
            ? input.review.aiLabelStatus !== "complete"
            : input.review.aiLabelStatus !== "not_applicable"))
      ) {
        return { kind: "invalid_review" } as const;
      }
      const reviewedAt = this.clock.now().toISOString();
      const updated: StoredDraftImageAsset = {
        ...candidate,
        asset: {
          ...candidate.asset,
          aiLabelStatus: input.review.aiLabelStatus,
          fileUrl:
            approved && this.assetBaseUrl !== null
              ? publicFileUrl(this.assetBaseUrl, candidate.storageKey)
              : null,
          manualReview: {
            aiLabelCompliance: input.review.aiLabelCompliance,
            colorAndCopyConsistency: input.review.colorAndCopyConsistency,
            garmentAndPersonIntegrity: input.review.garmentAndPersonIntegrity,
            mobileAndWechatPreview: input.review.mobileAndWechatPreview,
            notes: input.review.notes,
            reviewId: this.identifiers.nextReviewId(),
            reviewedAt,
            reviewerAccountId: input.actorId,
            rightsAndIdentityRisk: input.review.rightsAndIdentityRisk,
            scenarioAndImitability: input.review.scenarioAndImitability,
          },
          reviewStatus: approved ? "approved" : "rejected",
          rightsStatus: input.review.rightsStatus,
        },
      };
      const draftRevision = storedDraft.draft.draftRevision + 1;
      const result: DraftImageAssetResult = {
        asset: updated.asset,
        draftId: input.draftId,
        draftRevision,
        fortuneDate: storedDraft.draft.fortuneDate,
        imageSlot: updated.imageSlot,
        previewUrl: previewUrl(input.assetId),
        reviewLocked: updated.reviewLocked,
        selectedForSlot: updated.selectedForSlot,
      };
      await transaction.updateDraftImageAsset(updated);
      await transaction.updateDraft({
        draft: {
          ...storedDraft.draft,
          draftRevision,
          updatedAt: reviewedAt,
        },
        submittedContentVersion: null,
      });
      await transaction.insertIdempotency({
        idempotencyKey: input.idempotencyKey,
        operation: "image_review",
        requestHash,
        resourceId: input.assetId,
        response: result,
      });
      return { kind: "reviewed", result } as const;
    });
  }

  async readAssetBinary(assetId: string): Promise<{
    readonly bytes: Buffer;
    readonly mediaType: StoredDraftImageAsset["asset"]["mediaType"];
  } | null> {
    const candidate = await this.store.readImageAsset(assetId);
    if (candidate === null) return null;
    const bytes = await this.binaryStore.read(candidate.storageKey);
    return bytes === null ? null : { bytes, mediaType: candidate.asset.mediaType };
  }

  async readPublicAssetBinary(
    assetId: string,
    variant?: ImagePreviewVariant,
  ): Promise<{
    readonly bytes: Buffer;
    readonly mediaType: StoredDraftImageAsset["asset"]["mediaType"];
  } | null> {
    const candidate = await this.store.readPublicImageAsset(assetId);
    if (candidate === null) return null;
    if (variant && this.previews) {
      const bytes = await readImagePreview(this.previews, candidate.asset.sha256, variant);
      if (bytes) {
        // A private prepared file is not permission to deliver a now-withdrawn image.
        if (!(await this.store.readPublicImageAsset(assetId))) return null;
        return { bytes, mediaType: "image/jpeg" };
      }
    }
    const bytes = await this.binaryStore.read(candidate.storageKey);
    return bytes === null ? null : { bytes, mediaType: candidate.asset.mediaType };
  }

  async getDailyImageSet(contentVersion: string) {
    const view = await this.store.readDailyImageSetView(contentVersion);
    if (view === null) return null;
    return { ...view.imageSet, lifecycleRevision: view.projection.revision };
  }

  async withdrawVersionAsset(input: {
    readonly actorId: string;
    readonly assetId: string;
    readonly contentVersion: string;
    readonly expectedActiveContentVersion: string | null;
    readonly expectedLifecycleRevision: number;
    readonly idempotencyKey: string;
    readonly reason: string;
    readonly requestId: string;
  }): Promise<WithdrawVersionImageAssetResult> {
    if (
      !validRevision(input.expectedLifecycleRevision) ||
      !CONTENT_LIFECYCLE_IDEMPOTENCY_KEY_PATTERN.test(input.idempotencyKey) ||
      input.reason.trim().length === 0 ||
      !isWithdrawImageAssetRequest({
        expectedActiveContentVersion: input.expectedActiveContentVersion,
        reason: input.reason,
      })
    ) {
      return { kind: "invalid_argument" };
    }
    const requestHash = hash({
      assetId: input.assetId,
      contentVersion: input.contentVersion,
      expectedActiveContentVersion: input.expectedActiveContentVersion,
      expectedLifecycleRevision: input.expectedLifecycleRevision,
      reason: input.reason,
    });
    return this.store.transaction(async (transaction) => {
      await transaction.lockIdempotency(
        "image_withdrawal",
        input.contentVersion,
        input.idempotencyKey,
      );
      const prior = await transaction.findIdempotency(
        "image_withdrawal",
        input.contentVersion,
        input.idempotencyKey,
      );
      if (prior !== null) {
        return prior.requestHash === requestHash
          ? { kind: "existing", result: prior.response as ImageAssetWithdrawalResult }
          : { kind: "idempotency_conflict" };
      }
      const version = await transaction.findVersion(input.contentVersion);
      if (version === null) return { kind: "not_found" } as const;
      if (!(await transaction.lockImageAssetWithdrawal(input.assetId)))
        return { kind: "not_found" } as const;
      const projection = await transaction.getOrCreateProjectionForUpdate(version.fortuneDate);
      if (projection.revision !== input.expectedLifecycleRevision) {
        return { currentRevision: projection.revision, kind: "revision_mismatch" } as const;
      }
      if (projection.activeContentVersion !== input.expectedActiveContentVersion) {
        return { kind: "active_version_mismatch" } as const;
      }
      const current = await transaction.findDailyImageSetForUpdate(input.contentVersion);
      if (current === null || !current.assets.some((asset) => asset.assetId === input.assetId)) {
        return { kind: "not_found" } as const;
      }
      const globallyWithdrawn = new Set(
        await transaction.listGloballyWithdrawnAssetIds(
          current.assets.map((asset) => asset.assetId),
        ),
      );
      if (globallyWithdrawn.has(input.assetId)) return { kind: "invalid_state" } as const;
      const otherActiveImageSets = (
        await transaction.listActiveDailyImageSetsReferencingAssetForUpdate(input.assetId)
      ).filter((imageSet) => imageSet.contentVersion !== input.contentVersion);
      if (
        otherActiveImageSets.some(
          (imageSet) =>
            !imageSet.withdrawalEvents.some((event) => event.assetId === input.assetId) &&
            !requiredSlotsRemainAvailableAfterWithdrawal(
              imageSet,
              current.assets.find((asset) => asset.assetId === input.assetId)!.sha256,
            ),
        )
      ) {
        return { kind: "active_version_asset_reference" } as const;
      }
      const projected = projectDailyImageSet(current, [
        {
          assetId: input.assetId,
          auditEventId: "prospective-withdrawal",
          withdrawalEventId: "prospective-withdrawal",
          withdrawnAt: "9999-12-31T23:59:59.999Z",
          reason: input.reason,
        },
      ]);
      if (
        projection.activeContentVersion === input.contentVersion &&
        projected.slots.some(
          (slot) => slot.imageSlot !== "optional" && slot.deliveryStatus === "unavailable",
        )
      )
        return { kind: "withdrawal_blocked" } as const;
      const slots = projected.slots;
      let deliveryAction: ImageAssetWithdrawalResult["deliveryAction"] = "no_public_change";
      for (const slot of slots) {
        const previous = current.slots.find(
          (item) => item.imageSlot === slot.imageSlot && sameAudience(item.audience, slot.audience),
        );
        if (previous === undefined) continue;
        if (slot.servedCoverAssetId !== previous.servedCoverAssetId) {
          if (slot.deliveryStatus === "fallback") deliveryAction = "fallback_activated";
          else if (slot.deliveryStatus === "omitted" && deliveryAction !== "fallback_activated")
            deliveryAction = "optional_omitted";
        }
        if (
          deliveryAction === "no_public_change" &&
          slot.servedDetailAssetIds.length < previous.servedDetailAssetIds.length
        )
          deliveryAction = "detail_omitted";
      }

      const now = this.clock.now().toISOString();
      const lifecycleRevision = projection.revision + 1;
      const auditEventId = this.identifiers.nextAuditEventId();
      const event = {
        assetId: input.assetId,
        auditEventId,
        reason: input.reason,
        withdrawalEventId: this.identifiers.nextWithdrawalEventId(),
        withdrawnAt: now,
      };
      const dailyImageSet = projectDailyImageSet({ ...current, lifecycleRevision, slots }, [event]);
      if (!isAdminDailyImageSet(dailyImageSet)) return { kind: "withdrawal_blocked" } as const;
      const result: ImageAssetWithdrawalResult = {
        assetId: input.assetId,
        auditEventId,
        dailyImageSet,
        deliveryAction:
          projection.activeContentVersion === input.contentVersion
            ? deliveryAction
            : "no_public_change",
        lifecycleRevision,
      };
      await transaction.updateDailyImageSet(dailyImageSet);
      await transaction.insertAuditEvent({
        action: "image_asset_withdrawn",
        actorId: input.actorId,
        auditEventId,
        contentVersion: input.contentVersion,
        fortuneDate: version.fortuneDate,
        fromState: version.state,
        idempotencyKey: input.idempotencyKey,
        occurredAt: now,
        reason: input.reason,
        requestId: input.requestId,
        toState: version.state,
      });
      await transaction.insertImageAssetWithdrawalEvent({
        contentVersion: input.contentVersion,
        event,
      });
      await transaction.updateProjection({ ...projection, revision: lifecycleRevision });
      for (const reference of await transaction.listImageAssetReferences(input.assetId)) {
        await transaction.insertCachePurgeIntent({
          ...reference,
          createdAt: now,
          purgeIntentId: this.identifiers.nextCachePurgeIntentId(),
          requestId: input.requestId,
        });
      }
      await transaction.insertIdempotency({
        idempotencyKey: input.idempotencyKey,
        operation: "image_withdrawal",
        requestHash,
        resourceId: input.contentVersion,
        response: result,
      });
      return { kind: "withdrawn", result } as const;
    });
  }
}
