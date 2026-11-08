import type { components } from "@five/api-contract";
import { isPublicationCandidateAdminImageAsset } from "@five/api-contract/runtime";

import type { StoredDailyImageSet } from "./daily-image-asset.store";

type WithdrawalEvent = components["schemas"]["ImageAssetWithdrawalEvent"];

function mergedEvents(
  imageSet: StoredDailyImageSet,
  globallyApplicableEvents: readonly WithdrawalEvent[],
): WithdrawalEvent[] {
  const assets = new Map(imageSet.assets.map((asset) => [asset.assetId, asset]));
  const ordered = [...imageSet.withdrawalEvents, ...globallyApplicableEvents].sort(
    (left, right) =>
      left.withdrawnAt.localeCompare(right.withdrawnAt) ||
      left.withdrawalEventId.localeCompare(right.withdrawalEventId) ||
      left.assetId.localeCompare(right.assetId),
  );
  const byFile = new Map<string, WithdrawalEvent>();
  for (const event of ordered) {
    const asset = assets.get(event.assetId);
    if (asset !== undefined && !byFile.has(asset.sha256)) {
      byFile.set(asset.sha256, structuredClone(event));
    }
  }
  return [...byFile.values()];
}

/** Rebuilds mutable delivery fields from frozen references and global deny events. */
export function projectDailyImageSet(
  imageSet: StoredDailyImageSet,
  globallyApplicableEvents: readonly WithdrawalEvent[],
): StoredDailyImageSet {
  const withdrawalEvents = mergedEvents(imageSet, globallyApplicableEvents);
  const assets = new Map(imageSet.assets.map((asset) => [asset.assetId, asset]));
  const withdrawnFiles = new Set(
    withdrawalEvents.map((event) => assets.get(event.assetId)?.sha256),
  );
  const withdrawn = new Set(
    imageSet.assets
      .filter((asset) => withdrawnFiles.has(asset.sha256))
      .map((asset) => asset.assetId),
  );
  const slots: StoredDailyImageSet["slots"] = imageSet.slots.map((slot) => {
    const servedDetailAssetIds = slot.detailAssetIds.filter(
      (assetId) =>
        !withdrawn.has(assetId) && isPublicationCandidateAdminImageAsset(assets.get(assetId)),
    );
    const coverUsable =
      !withdrawn.has(slot.coverAssetId) &&
      isPublicationCandidateAdminImageAsset(assets.get(slot.coverAssetId));
    const base = { ...slot, servedDetailAssetIds };
    if (slot.imageSlot === "optional") {
      return coverUsable
        ? {
            ...base,
            deliveryStatus: "active",
            imageSlot: "optional",
            servedCoverAssetId: slot.coverAssetId,
          }
        : {
            ...base,
            deliveryStatus: "omitted",
            imageSlot: "optional",
            servedCoverAssetId: null,
          };
    }
    if (slot.fallbackAssetId === null) {
      throw new Error(`Required image slot ${slot.lookId} is missing its frozen fallback`);
    }
    const requiredBase = {
      ...base,
      fallbackAssetId: slot.fallbackAssetId,
      imageSlot: slot.imageSlot,
    };
    const fallbackUsable =
      !withdrawn.has(slot.fallbackAssetId) &&
      isPublicationCandidateAdminImageAsset(assets.get(slot.fallbackAssetId));
    if (coverUsable) {
      return {
        ...requiredBase,
        deliveryStatus: "active",
        servedCoverAssetId: slot.coverAssetId,
      };
    }
    if (!fallbackUsable) {
      return {
        ...requiredBase,
        deliveryStatus: "unavailable",
        servedCoverAssetId: null,
      };
    }
    return {
      ...requiredBase,
      deliveryStatus: "fallback",
      servedCoverAssetId: slot.fallbackAssetId,
    };
  });
  return { ...structuredClone(imageSet), slots, withdrawalEvents };
}

/** True only when the current delivery projection actually references the asset. */
export function isDeliveredImageAsset(imageSet: StoredDailyImageSet, assetId: string): boolean {
  return imageSet.slots.some(
    (slot) => slot.servedCoverAssetId === assetId || slot.servedDetailAssetIds.includes(assetId),
  );
}
