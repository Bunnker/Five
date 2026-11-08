import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import type { components } from "@five/api-contract";
import { describe, expect, it } from "vitest";
import {
  createImageInspection,
  inspectImageReview,
  projectImageInspection,
  imageInspectionEtag,
  type ImageInspectionRequest,
} from "./image-inspection";
import { imageReuseReasons } from "./outfit-library.rules";
import { isOutfitSchema } from "./outfit-library.validation";

const fixtures = JSON.parse(
  readFileSync(resolve(process.cwd(), "../../docs/api/examples/outfit-library.json"), "utf8"),
) as Record<string, { example: { value: unknown } }>;
const source = (
  fixtures.imageUploadNew!.example.value as components["schemas"]["OutfitImageUploadResult"]
).asset;
const partial = fixtures.inspectionPartial!.example.value as ImageInspectionRequest;
function complete(): ImageInspectionRequest {
  return {
    ...structuredClone(partial),
    checks: {
      colorAndCopyConsistency: "passed",
      garmentAndPersonIntegrity: "passed",
      rightsAndIdentityRisk: "passed",
      scenarioAndImitability: "passed",
      mobileAndWechatPreview: "passed",
      aiLabelCompliance: "passed",
    },
    rightsStatus: "cleared",
    rightsEvidence: [{ kind: "license", reference: "本地授权材料A，人工确认可用于穿搭展示" }],
  };
}
function record(review: ImageInspectionRequest, asset = source) {
  const result = createImageInspection({
    source: asset,
    review,
    revision: 1,
    inspectionId: "inspection-test-001",
    actorId: "operator",
    recordedAt: "2026-09-11T08:00:00Z",
  });
  if ("message" in result) throw new Error(result.message);
  return result;
}
describe("append-only image checks", () => {
  it("permits a classified pending asset without fabricating checks, but keeps rejected and withdrawn assets blocked", () => {
    const entry = fixtures.profile!.example.value;
    if (!isOutfitSchema("OutfitImageProfile", entry) || !entry.profile)
      throw new Error("Missing classified fixture");
    const profile = { ...entry.profile, confirmed: true, reuseEnabled: true };
    const current = projectImageInspection(source, record(partial));
    expect(current.reviewStatus).toBe("pending");
    expect(imageReuseReasons(current, profile, false)).toEqual([]);
    expect(imageReuseReasons({ ...current, reviewStatus: "rejected" }, profile, false)).toContain(
      "review_incomplete",
    );
    expect(imageReuseReasons({ ...current, rightsStatus: "revoked" }, profile, false)).toContain(
      "rights_incomplete",
    );
    expect(imageReuseReasons(current, profile, true)).toContain("asset_withdrawn");
    expect(source.manualReview).toBeNull();
  });

  it("preserves partial statuses and the original source without promoting reuse", () => {
    const before = structuredClone(source);
    const saved = record(partial);
    expect(saved.reviewStatus).toBe("pending");
    expect(saved.review.checks.colorAndCopyConsistency).toBe("passed");
    const current = projectImageInspection(source, saved);
    expect(current.reviewStatus).toBe("pending");
    expect(current.manualReview).toBeNull();
    expect(source).toEqual(before);
  });
  it("projects a complete review and real rights records into a new working asset", () => {
    const saved = record(complete());
    expect(isOutfitSchema("OutfitImageInspection", saved)).toBe(true);
    const current = projectImageInspection(source, saved);
    expect(current).toMatchObject({
      assetId: source.assetId,
      sha256: source.sha256,
      reviewStatus: "approved",
      rightsStatus: "cleared",
      manualReview: { reviewId: saved.inspectionId },
    });
    expect(current.rightsRecordIds).toEqual(saved.rightsRecords.map((item) => item.rightsRecordId));
    expect(current.sourceMaterialReferences).toEqual(source.sourceMaterialReferences);
    const profile = (fixtures.profile!.example.value as components["schemas"]["OutfitImageProfile"])
      .profile!;
    expect(imageReuseReasons(current, { ...profile, reuseEnabled: false }, false)).toContain(
      "reuse_disabled",
    );
    expect(imageReuseReasons(current, profile, true)).toContain("asset_withdrawn");
  });
  it("requires actual rights references instead of an intake placeholder", () => {
    expect(inspectImageReview(source, { ...complete(), rightsEvidence: [] })).toMatchObject({
      kind: "invalid",
    });
    expect(
      inspectImageReview(source, {
        ...complete(),
        rightsEvidence: [{ kind: "internal_record", reference: "pending-upload-original" }],
      }),
    ).toMatchObject({ kind: "invalid" });
    const item = complete().rightsEvidence[0]!;
    expect(
      inspectImageReview(source, { ...complete(), rightsEvidence: [item, item] }),
    ).toMatchObject({ kind: "invalid" });
  });
  it("rejects incompatible AI labels and waits for a complete AI label", () => {
    const ai = {
      ...source,
      sourceType: "ai_generated" as const,
      generationMethod: "external_tool" as const,
      declaredModel: "gpt-image-2",
      promptVersion: "manual-v1",
      generatedAt: "2026-09-11T08:00:00Z",
      reproductionReference: "generation-record",
      aiLabelStatus: "pending" as const,
    };
    expect(inspectImageReview(ai, complete())).toMatchObject({ kind: "invalid" });
    expect(inspectImageReview(ai, { ...complete(), aiLabelStatus: "pending" })).toEqual({
      kind: "valid",
      status: "pending",
    });
    expect(inspectImageReview(ai, { ...complete(), aiLabelStatus: "complete" })).toEqual({
      kind: "valid",
      status: "approved",
    });
    expect(inspectImageReview(source, { ...complete(), aiLabelStatus: "complete" })).toMatchObject({
      kind: "invalid",
    });
  });
  it("keeps failures explicit even when some checks have not been completed", () => {
    expect(
      record({ ...partial, checks: { ...partial.checks, garmentAndPersonIntegrity: "failed" } })
        .reviewStatus,
    ).toBe("rejected");
    expect(record({ ...complete(), rightsStatus: "revoked" }).reviewStatus).toBe("rejected");
  });
  it("rejects a stored verdict that contradicts the checks or belongs to another asset", () => {
    expect(() =>
      projectImageInspection(source, { ...record(partial), reviewStatus: "approved" }),
    ).toThrow(/contradicts/);
    expect(() =>
      projectImageInspection(source, { ...record(complete()), assetId: "other-asset" }),
    ).toThrow(/contradicts/);
    expect(imageInspectionEtag(source, 1)).not.toBe(imageInspectionEtag(source, 2));
    expect(imageInspectionEtag(source, 1)).not.toBe(
      imageInspectionEtag({ ...source, altText: "changed source" }, 1),
    );
  });
});
