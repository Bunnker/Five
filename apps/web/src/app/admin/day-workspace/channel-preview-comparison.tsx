"use client";

import { useEffect, useState, type ComponentProps } from "react";
import { adminApi, type AdminDayDetail, type AdminContentVersion } from "../admin-api";
import {
  AdminDailyExperienceContent,
  type AdminPreviewImage,
} from "../content/daily-experience-preview";
import type { OutfitAudience } from "../library/outfit-library-api";
import { PreviewComparison } from "./preview-comparison";

type Props = Omit<
  ComponentProps<typeof PreviewComparison>,
  "displayAudienceLabel" | "displayDescription"
> & {
  detail: AdminDayDetail;
  audience?: OutfitAudience | undefined;
  surface: "mini-program" | "web";
};
type ChannelPreview = {
  key: string;
  modules: AdminContentVersion["snapshot"];
  images: AdminPreviewImage[];
};

function defaultPreviewAudience(preview: AdminDayDetail["preview"]): string {
  if (preview?.audience === "men") return "男装";
  if (preview?.audience === "women") return "女装";
  const looks = Array.isArray(preview?.looks) ? preview.looks : [];
  const formulas = Array.isArray(preview?.outfitFormulas) ? preview.outfitFormulas : [];
  const codes = new Set([
    ...looks.flatMap((look) => (look?.audience?.code ? [look.audience.code] : [])),
    ...formulas.flatMap((formula) => (formula?.audience?.code ? [formula.audience.code] : [])),
  ]);
  if (codes.size === 1 && codes.has("adult_women")) return "女装";
  if (codes.size === 1 && codes.has("adult_men")) return "男装";
  if (
    codes.size > 0 &&
    [...codes].every((code) => code === "adult_unisex" || code === "adult_general")
  )
    return "中性穿搭";
  return "默认频道，未区分男女";
}

/** Read current version facts; editing modules must never stand in for public content. */
export function ChannelPreviewComparison({ detail, audience, surface, ...comparison }: Props) {
  const [channelPreview, setChannelPreview] = useState<ChannelPreview | null>(null);
  const version = detail.preview?.versions?.contentVersion;
  const audienceCode = audience?.code;
  const label = audienceCode === "adult_men" ? "男装" : "女装";
  const defaultLabel = defaultPreviewAudience(detail.preview);
  const key = `${detail.summary.fortuneDate}:${version ?? "none"}:${detail.concurrency.lifecycleRevision}:${audienceCode ?? "legacy"}`;
  const needsChannel = audience !== undefined && defaultLabel !== label;
  useEffect(() => {
    if (
      !needsChannel ||
      version === undefined ||
      audienceCode === undefined ||
      !["published", "scheduled", "approved"].includes(detail.previewSource)
    )
      return;
    let disposed = false;
    void (async () => {
      const [content, imageSet] = await Promise.all([
        adminApi.getContentVersion(version),
        adminApi.getDailyImageSet(version),
      ]);
      if (disposed || !content.ok || !imageSet.ok) return;
      if (
        content.data.contentVersion !== version ||
        imageSet.data.contentVersion !== version ||
        content.data.fortuneDate !== detail.summary.fortuneDate ||
        imageSet.data.fortuneDate !== detail.summary.fortuneDate ||
        content.data.lifecycleRevision !== imageSet.data.lifecycleRevision ||
        (detail.previewSource === "published" &&
          (content.data.state !== "published" || content.data.activeContentVersion !== version))
      )
        return;
      const channel = content.data.snapshot.audience_channels?.find(
        (item) => item.audience.code === audienceCode,
      );
      if (channel === undefined) return;
      if (
        channel.copy_and_formula.outfitFormulas.some(
          (formula) => formula.audience.code !== audienceCode,
        ) ||
        channel.visual_and_rights.looks.some((look) => look.audience.code !== audienceCode)
      )
        return;
      const slots = imageSet.data.slots.filter((slot) => slot.audience?.code === audienceCode);
      if (
        slots.length !== channel.visual_and_rights.looks.length ||
        slots.some(
          (slot) =>
            !channel.visual_and_rights.looks.some(
              (look) =>
                look.lookId === slot.lookId &&
                look.imageSlot === slot.imageSlot &&
                look.coverAssetId === slot.coverAssetId &&
                look.fallbackAssetId === slot.fallbackAssetId,
            ),
        )
      )
        return;
      const images: AdminPreviewImage[] = [];
      for (const slot of slots) {
        if (
          slot.servedCoverAssetId === null ||
          (slot.deliveryStatus !== "active" && slot.deliveryStatus !== "fallback")
        )
          continue;
        const asset = imageSet.data.assets.find((item) => item.assetId === slot.servedCoverAssetId);
        if (asset === undefined) return;
        images.push({
          asset,
          imageSlot: slot.imageSlot,
          selectedForSlot: true,
          previewUrl: `/admin/api/v1/image-assets/${encodeURIComponent(asset.assetId)}/preview`,
        });
      }
      setChannelPreview({
        key,
        modules: {
          ...content.data.snapshot,
          copy_and_formula: channel.copy_and_formula,
          visual_and_rights: channel.visual_and_rights,
        },
        images,
      });
    })();
    return () => {
      disposed = true;
    };
  }, [key, needsChannel, version, audienceCode, detail.summary.fortuneDate, detail.previewSource]);
  const exact = needsChannel && channelPreview?.key === key ? channelPreview : null;
  const displayAudienceLabel =
    audience === undefined
      ? undefined
      : detail.preview === null
        ? "暂无版本预览"
        : exact !== null || !needsChannel
          ? label
          : `${defaultLabel}（默认预览）`;
  return (
    <PreviewComparison
      {...comparison}
      displayAudienceLabel={displayAudienceLabel}
      displayDescription={
        audience === undefined
          ? undefined
          : detail.preview === null
            ? `当前没有该日期的版本预览；本次${label}编辑内容尚未替换用户展示。`
            : exact !== null || !needsChannel
              ? `${label}频道的版本预览，用于与本次${label}修改对比。`
              : `当前仅有${defaultLabel}的默认版本预览；尚未读取到${label}频道的展示内容，这份预览不代表${label}。`
      }
      display={
        exact === null ? (
          comparison.display
        ) : (
          <AdminDailyExperienceContent
            fortuneDate={detail.summary.fortuneDate}
            modules={exact.modules}
            images={exact.images}
            revisionLabel={`display-${version}-${audienceCode}`}
            surface={surface}
          />
        )
      }
    />
  );
}
