import type { components } from "@five/api-contract";
import { isAdminImageAsset } from "@five/api-contract/runtime";
import { outfitHash } from "./outfit-library.rules";
import type { LibraryResult, LibraryWriteContext } from "./outfit-library.types";

export type ImageInspection = components["schemas"]["OutfitImageInspection"];
export type ImageInspectionRequest = components["schemas"]["OutfitImageInspectionRequest"];
type Asset = components["schemas"]["AdminImageAsset"];
export function inspectionNeedsReconfirmation(status: Asset["reviewStatus"]): boolean {
  return status === "rejected" || status === "withdrawn";
}
export interface ImageInspectionStore {
  read(
    assetId: string,
    page: { limit: number; before?: number },
  ): Promise<LibraryResult<components["schemas"]["OutfitImageInspectionHistory"]>>;
  append(
    assetId: string,
    review: ImageInspectionRequest,
    context: LibraryWriteContext,
  ): Promise<LibraryResult<ImageInspection>>;
}

export function imageInspectionEtag(source: Asset, revision: number): string {
  return `"image-inspection-${outfitHash({ source, revision }).slice(0, 40)}"`;
}

export function inspectImageReview(
  source: Asset,
  review: ImageInspectionRequest,
):
  | { kind: "valid"; status: ImageInspection["reviewStatus"] }
  | { kind: "invalid"; message: string } {
  if (
    source.sourceType === "ai_generated"
      ? review.aiLabelStatus === "not_applicable"
      : review.aiLabelStatus !== "not_applicable"
  )
    return { kind: "invalid", message: "AI标识状态必须与原图片来源一致。" };
  if (
    review.rightsStatus === "cleared" &&
    (review.rightsEvidence.length === 0 ||
      review.rightsEvidence.some((item) => /^pending-upload-/u.test(item.reference.trim())))
  )
    return {
      kind: "invalid",
      message: "权利已确认需要实际材料引用，待补材料编号不能作为确认依据。",
    };
  if (
    new Set(review.rightsEvidence.map((item) => `${item.kind}\u0000${item.reference.trim()}`))
      .size !== review.rightsEvidence.length
  )
    return { kind: "invalid", message: "权利材料引用不能重复。" };
  const checks = Object.values(review.checks);
  if (
    checks.includes("failed") ||
    review.rightsStatus === "rejected" ||
    review.rightsStatus === "revoked" ||
    review.aiLabelStatus === "failed"
  )
    return { kind: "valid", status: "rejected" };
  return {
    kind: "valid",
    status:
      checks.every((value) => value === "passed") &&
      review.rightsStatus === "cleared" &&
      (source.sourceType === "ai_generated"
        ? review.aiLabelStatus === "complete"
        : review.aiLabelStatus === "not_applicable")
        ? "approved"
        : "pending",
  };
}

export function createImageInspection(input: {
  source: Asset;
  review: ImageInspectionRequest;
  inspectionId: string;
  revision: number;
  actorId: string;
  recordedAt: string;
}): ImageInspection | { message: string } {
  const decision = inspectImageReview(input.source, input.review);
  if (decision.kind === "invalid") return { message: decision.message };
  return {
    inspectionId: input.inspectionId,
    assetId: input.source.assetId,
    revision: input.revision,
    actorId: input.actorId,
    recordedAt: input.recordedAt,
    reviewStatus: decision.status,
    review: structuredClone(input.review),
    rightsRecords: input.review.rightsEvidence.map((item, index) => ({
      rightsRecordId: `rights-${input.inspectionId}-${index + 1}`,
      kind: item.kind,
      reference: item.reference.trim(),
      recordedAt: input.recordedAt,
    })),
  };
}

/** Produces current working metadata; the caller must never write this over a frozen source/snapshot. */
export function projectImageInspection(source: Asset, inspection: ImageInspection): Asset {
  const decision = inspectImageReview(source, inspection.review);
  if (
    inspection.assetId !== source.assetId ||
    decision.kind !== "valid" ||
    decision.status !== inspection.reviewStatus
  )
    throw new Error("Stored image inspection contradicts its source");
  const result: Asset = {
    ...structuredClone(source),
    reviewStatus: source.reviewStatus === "withdrawn" ? "withdrawn" : inspection.reviewStatus,
    rightsStatus: inspection.review.rightsStatus,
    aiLabelStatus: inspection.review.aiLabelStatus,
    rightsRecordIds: inspection.rightsRecords.length
      ? inspection.rightsRecords.map((record) => record.rightsRecordId)
      : source.rightsRecordIds,
    manualReview:
      inspection.reviewStatus === "approved"
        ? {
            reviewId: inspection.inspectionId,
            reviewerAccountId: inspection.actorId,
            reviewedAt: inspection.recordedAt,
            notes: inspection.review.notes,
            colorAndCopyConsistency: "passed",
            garmentAndPersonIntegrity: "passed",
            rightsAndIdentityRisk: "passed",
            scenarioAndImitability: "passed",
            mobileAndWechatPreview: "passed",
            aiLabelCompliance: "passed",
          }
        : null,
  };
  if (!isAdminImageAsset(result))
    throw new Error("Image inspection projection violates asset contract");
  return result;
}
