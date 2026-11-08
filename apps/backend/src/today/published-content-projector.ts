import type { components } from "@five/api-contract";
import { isAdminDailyImageSet } from "@five/api-contract/runtime";

import { resolveGanzhiYearMonth } from "../calendar/ganzhi-year-month";
import { publicColorBasis } from "../calendar/day-color-basis";
import { evaluateContentPreflight } from "../content-lifecycle/content-preflight";
import type { StoredContentVersion } from "../content-lifecycle/content-lifecycle.store";
import type { StoredDailyImageSet } from "../daily-images/daily-image-asset.store";

type AdminImageAsset = components["schemas"]["AdminImageAsset"];
type DailyContent = components["schemas"]["DailyContent"];
type PublicImageAsset = components["schemas"]["PublicImageAsset"];
type PublicLook = components["schemas"]["PublicLook"];
type UserAudience = components["schemas"]["UserAudience"];
type DraftModules = components["schemas"]["DraftModules"];
type CopyAndFormulaModule = components["schemas"]["CopyAndFormulaModule"];
type VisualAndRightsModule = components["schemas"]["VisualAndRightsModule"];

const REVIEWED_AI_DISCLOSURE = "AI 生成穿搭示意图";

type ImageUrlResolver = (asset: AdminImageAsset) => string;

function audienceCode(audience: UserAudience): string | null {
  if (audience === "women") return "adult_women";
  if (audience === "men") return "adult_men";
  return null;
}

function channelModules(
  snapshot: DraftModules,
  audience: UserAudience | undefined,
): { copy: CopyAndFormulaModule | null; visual: VisualAndRightsModule | null } {
  if (audience !== undefined) {
    const target = audienceCode(audience);
    const candidates = target === null ? [] : (snapshot.audience_channels ?? []);
    const channel =
      candidates.find((candidate) => candidate.audience.code === target) ??
      candidates.find((candidate) =>
        ["adult_unisex", "adult_general"].includes(candidate.audience.code),
      );
    if (channel !== undefined) {
      return {
        copy: channel.copy_and_formula,
        visual: channel.visual_and_rights,
      };
    }
  }
  return {
    copy: snapshot.copy_and_formula,
    visual: snapshot.visual_and_rights,
  };
}

function publicImage(
  asset: AdminImageAsset | undefined,
  resolveUrl: ImageUrlResolver,
): PublicImageAsset | null {
  if (asset === undefined) return null;

  const aiGenerated = asset.sourceType === "ai_generated";
  return {
    aiDisclosure: aiGenerated ? REVIEWED_AI_DISCLOSURE : null,
    aiGenerated,
    altText: asset.altText,
    assetId: asset.assetId,
    height: asset.height,
    mediaType: asset.mediaType,
    url: resolveUrl(asset),
    width: asset.width,
  };
}

function imageSlotAudience(slot: StoredDailyImageSet["slots"][number]): string {
  const audience = (slot as typeof slot & { readonly audience?: { readonly code?: unknown } })
    .audience;
  return typeof audience?.code === "string" ? audience.code : "adult_women";
}

function projectDailyContentSnapshotWithUrls(
  version: StoredContentVersion,
  imageSet: StoredDailyImageSet,
  allowedStates: ReadonlySet<StoredContentVersion["state"]>,
  resolveUrl: ImageUrlResolver,
  audience?: UserAudience,
): DailyContent | null {
  const calendar = version.snapshot.calendar_algorithm;
  const selected = channelModules(version.snapshot, audience);
  const copy = selected.copy;
  const visual = selected.visual;
  const poster = version.snapshot.poster_consistency;
  if (
    !allowedStates.has(version.state) ||
    version.effectiveFrom === null ||
    version.effectiveTo === null ||
    calendar === null ||
    copy === null ||
    visual === null ||
    poster === null ||
    !isAdminDailyImageSet(imageSet) ||
    imageSet.contentVersion !== version.contentVersion ||
    imageSet.fortuneDate !== version.fortuneDate
  ) {
    return null;
  }

  if (
    calendar.colorBasis !== undefined &&
    evaluateContentPreflight(version.snapshot, [], version.fortuneDate).some(
      (check) =>
        (check.code === "calendar_algorithm" || check.code === "calendar_golden_data") &&
        check.status !== "passed",
    )
  )
    return null;

  const assets = new Map(imageSet.assets.map((asset) => [asset.assetId, asset]));
  const targetAudience = audienceCode(audience ?? "women") ?? "adult_women";
  const slots = new Map(
    imageSet.slots
      .filter((slot) => imageSlotAudience(slot) === targetAudience)
      .map((slot) => [slot.lookId, slot]),
  );
  const looks: PublicLook[] = [];

  for (const look of [...visual.looks].sort((left, right) => left.sortOrder - right.sortOrder)) {
    const slot = slots.get(look.lookId);
    if (slot === undefined && look.imageSlot === "optional") continue;
    if (slot === undefined) return null;
    if (slot.deliveryStatus === "omitted" && look.imageSlot === "optional") continue;
    if (slot.servedCoverAssetId === null) return null;

    const coverImage = publicImage(assets.get(slot.servedCoverAssetId), resolveUrl);
    if (coverImage === null) return null;
    const detailImages = slot.servedDetailAssetIds.map((assetId) =>
      publicImage(assets.get(assetId), resolveUrl),
    );
    if (detailImages.some((asset) => asset === null)) return null;

    looks.push({
      alternatives: structuredClone(look.alternatives),
      audience: structuredClone(look.audience),
      coverImage,
      detailImages: detailImages as PublicImageAsset[],
      formulaId: look.formulaId,
      items: structuredClone(look.items),
      lookId: look.lookId,
      requiredForPublish: look.requiredForPublish,
      scenario: structuredClone(look.scenario),
      sortOrder: look.sortOrder,
      title: look.title,
    });
  }

  return {
    ...(calendar.colorBasis === undefined
      ? {}
      : { colorBasis: publicColorBasis(calendar.colorBasis) }),
    ...(calendar.publicDaily === undefined
      ? {}
      : { publicDaily: structuredClone(calendar.publicDaily) }),
    balanceSuggestion: structuredClone(copy.balanceSuggestion),
    basis: structuredClone(copy.basis),
    calendar: {
      ...structuredClone(calendar.calendar),
      // 兼容旧快照；仅派生年月展示字段，既有日干支与快照均保持原样。
      ...resolveGanzhiYearMonth(version.fortuneDate),
    },
    effectiveFrom: version.effectiveFrom,
    effectiveTo: version.effectiveTo,
    fortuneDate: version.fortuneDate,
    ...(audience === undefined ? {} : { audience }),
    looks,
    outfitFormulas: structuredClone(copy.outfitFormulas),
    share: structuredClone(copy.share),
    tiers: structuredClone(calendar.tiers),
    versions: {
      algorithmVersion: calendar.algorithmVersion,
      assetManifestVersion: visual.assetManifestVersion,
      calendarDataVersion: calendar.calendarDataVersion,
      calendarRuleVersion: calendar.calendarRuleVersion,
      contentVersion: version.contentVersion,
      copyVersion: copy.copyVersion,
      outfitVersion: copy.outfitVersion,
      posterTemplateVersion: poster.posterTemplateVersion,
    },
  };
}

export function projectDailyContentSnapshot(
  version: StoredContentVersion,
  imageSet: StoredDailyImageSet,
  allowedStates: ReadonlySet<StoredContentVersion["state"]>,
  audience?: UserAudience,
): DailyContent | null {
  return projectDailyContentSnapshotWithUrls(
    version,
    imageSet,
    allowedStates,
    (asset) => asset.fileUrl ?? `/api/v1/image-assets/${encodeURIComponent(asset.assetId)}`,
    audience,
  );
}

export function projectAdminDailyContentSnapshot(
  version: StoredContentVersion,
  imageSet: StoredDailyImageSet,
  allowedStates: ReadonlySet<StoredContentVersion["state"]>,
  audience?: UserAudience,
): DailyContent | null {
  return projectDailyContentSnapshotWithUrls(
    version,
    imageSet,
    allowedStates,
    (asset) => `/admin/api/v1/image-assets/${encodeURIComponent(asset.assetId)}/preview`,
    audience,
  );
}

export function projectPublishedDailyContent(
  version: StoredContentVersion,
  imageSet: StoredDailyImageSet,
  audience?: UserAudience,
): DailyContent | null {
  return projectDailyContentSnapshot(version, imageSet, new Set(["published"]), audience);
}
