import { createHash } from "node:crypto";
import { isAdminDailyImageSet } from "@five/api-contract/runtime";

import type {
  ContentDraft,
  StoredContentVersion,
} from "../content-lifecycle/content-lifecycle.store";
import { projectAdminDailyContentSnapshot } from "../today/published-content-projector";

/** Projects only the supplied immutable read snapshot. Preparing missing
 * content, querying current assets and deciding publication remain elsewhere. */
export function projectAdminDraftPreview(
  draft: Pick<ContentDraft, "draftId" | "draftRevision" | "fortuneDate" | "modules" | "updatedAt">,
  window: { readonly effectiveFrom: string; readonly effectiveTo: string },
) {
  const visual = draft.modules.visual_and_rights;
  if (visual === null) return null;
  const identity = createHash("sha256").update(draft.draftId).digest("hex");
  const contentVersion = `working-copy-${identity}-r${draft.draftRevision}`;
  const version: StoredContentVersion = {
    contentVersion,
    createdAt: draft.updatedAt,
    draftId: draft.draftId,
    effectiveFrom: window.effectiveFrom,
    effectiveTo: window.effectiveTo,
    fortuneDate: draft.fortuneDate,
    preflightChecks: [],
    snapshot: draft.modules,
    state: "approved",
  };
  const dailyImageSet = {
    assets: structuredClone(visual.assets),
    contentVersion,
    fortuneDate: draft.fortuneDate,
    lifecycleRevision: 1,
    slots: visual.looks.map((look) => ({
      coverAssetId: look.coverAssetId,
      deliveryStatus: "active" as const,
      detailAssetIds: structuredClone(look.detailAssetIds),
      fallbackAssetId: look.fallbackAssetId,
      imageSlot: look.imageSlot,
      lookId: look.lookId,
      servedCoverAssetId: look.coverAssetId,
      servedDetailAssetIds: structuredClone(look.detailAssetIds),
    })),
    withdrawalEvents: [],
  };
  if (!isAdminDailyImageSet(dailyImageSet)) return null;
  const preview = projectAdminDailyContentSnapshot(version, dailyImageSet, new Set(["approved"]));
  if (preview === null) return null;
  return {
    imageSlots: dailyImageSet.slots.map((slot) => ({
      deliveryStatus: slot.deliveryStatus,
      imageSlot: slot.imageSlot,
      servedCoverAssetId: slot.servedCoverAssetId,
    })),
    preview,
    source: "draft" as const,
  };
}
