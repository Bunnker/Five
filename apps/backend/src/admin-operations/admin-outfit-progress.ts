import type { components } from "@five/api-contract";
import type { StoredDraftImageAsset } from "../daily-images/daily-image-asset.store";

type Progress = components["schemas"]["AdminOutfitProgress"];
type Slot = components["schemas"]["DailyImageSlot"];
const SLOTS: readonly Slot[] = ["required_primary", "required_alternative", "optional"];

/** Selection and inspection are different facts. A pending check must not erase
 * a real draft binding; one file also cannot count as two outfits. */
export function draftOutfitProgress(
  source: "editing" | "draft",
  candidates: readonly StoredDraftImageAsset[],
): Progress {
  const usedFiles = new Set<string>();
  const selected: StoredDraftImageAsset[] = [];
  const missingSlots: Slot[] = [];
  for (const slot of SLOTS) {
    const candidate = candidates.find(
      (item) =>
        item.imageSlot === slot &&
        item.selectedForSlot === true &&
        item.asset.reviewStatus !== "withdrawn" &&
        item.storageKey.trim().length > 0 &&
        !usedFiles.has(item.asset.sha256),
    );
    if (candidate === undefined) missingSlots.push(slot);
    else {
      selected.push(candidate);
      usedFiles.add(candidate.asset.sha256);
    }
  }
  return {
    source,
    targetCount: 3,
    selectedCount: selected.length,
    pendingReviewCount: selected.filter((item) => item.asset.reviewStatus !== "approved").length,
    missingSlots,
  };
}

export function displayedOutfitProgress(
  slots: readonly { imageSlot: Slot; deliveryStatus: string; servedCoverAssetId: string | null }[],
): Progress {
  const seen = new Set<string>();
  const missingSlots = SLOTS.filter((slot) => {
    const image = slots.find(
      (item) =>
        item.imageSlot === slot &&
        item.deliveryStatus === "active" &&
        item.servedCoverAssetId !== null,
    );
    if (!image?.servedCoverAssetId || seen.has(image.servedCoverAssetId)) return true;
    seen.add(image.servedCoverAssetId);
    return false;
  });
  return {
    source: slots.length ? "display" : "none",
    targetCount: 3,
    selectedCount: seen.size,
    pendingReviewCount: slots.length ? null : 0,
    missingSlots,
  };
}
