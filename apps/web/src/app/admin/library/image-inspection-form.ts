import type { components } from "@five/api-contract";
export type InspectionReview = components["schemas"]["OutfitImageInspectionRequest"];
export type InspectionHistory = components["schemas"]["OutfitImageInspectionHistory"];
export const inspectionCheckLabels: Record<keyof InspectionReview["checks"], string> = {
  colorAndCopyConsistency: "颜色与文字一致",
  garmentAndPersonIntegrity: "衣物与人物完整",
  rightsAndIdentityRisk: "权利与人物权益",
  scenarioAndImitability: "场景适用且能照着穿",
  mobileAndWechatPreview: "手机与微信显示",
  aiLabelCompliance: "AI标识符合来源",
};
export function initialInspectionReview(history: InspectionHistory): InspectionReview {
  return history.latest
    ? structuredClone(history.latest.review)
    : {
        checks: {
          colorAndCopyConsistency: "pending",
          garmentAndPersonIntegrity: "pending",
          rightsAndIdentityRisk: "pending",
          scenarioAndImitability: "pending",
          mobileAndWechatPreview: "pending",
          aiLabelCompliance: "pending",
        },
        rightsStatus: "pending",
        aiLabelStatus: history.source.sourceType === "ai_generated" ? "pending" : "not_applicable",
        rightsEvidence: [],
        notes: "",
      };
}
/** Refresh untouched fields while preserving only the operator's unsaved edits. */
export function mergeInspectionInput(
  local: InspectionReview,
  base: InspectionReview,
  next: InspectionReview,
): InspectionReview {
  const result = structuredClone(next);
  for (const key of Object.keys(inspectionCheckLabels) as (keyof InspectionReview["checks"])[])
    if (local.checks[key] !== base.checks[key]) result.checks[key] = local.checks[key];
  for (const key of ["rightsStatus", "aiLabelStatus", "notes"] as const)
    if (local[key] !== base[key]) Object.assign(result, { [key]: local[key] });
  if (JSON.stringify(local.rightsEvidence) !== JSON.stringify(base.rightsEvidence))
    result.rightsEvidence = structuredClone(local.rightsEvidence);
  return result;
}
