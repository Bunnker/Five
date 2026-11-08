import { headers } from "next/headers";
import { MiniLookCard } from "../../components/mini-program-content";
import { OutfitDetailImage } from "../../components/outfit-detail-image";
import { FoundationAction, ColorSwatch } from "../../components/visual-foundation";
import { reviewedColorPalette } from "../../lib/color-palette";
import { parsePublicChannelId, withPublicChannelId } from "../../lib/channel-links";
import { loadOutfitPageData, type OutfitSearchParamValue } from "../../lib/outfit-page-data";
import { OutfitAnalyticsReporter } from "./outfit-analytics-reporter";

export const dynamic = "force-dynamic";
interface OutfitsPageProps {
  searchParams: Promise<Record<string, OutfitSearchParamValue>>;
}

export default async function OutfitsPage({ searchParams }: OutfitsPageProps) {
  const [params, requestHeaders] = await Promise.all([searchParams, headers()]);
  const channelId = parsePublicChannelId(params.channelId) ?? "organic";
  const resolution = await loadOutfitPageData({
    params,
    requestId: requestHeaders.get("x-request-id"),
  });
  if (resolution.status === "selection-error" || resolution.status === "detail-error") {
    const stale = resolution.reason === "stale";
    const notices =
      resolution.status === "selection-error"
        ? {
            invalid: ["暂时找不到这条搭配", "暂时找不到这条搭配，请从首页重新选择。"],
            stale: ["这条搭配已经更新", "这条搭配已经更新，请从首页重新选择。"],
            unavailable: ["今日搭配暂时无法打开", "今日内容还没有加载成功，请稍后再试。"],
          }
        : {
            invalid: ["暂时找不到这套搭配", "链接信息不完整，请从今日搭配重新选择。"],
            missing: ["这套搭配暂时无法查看", "这套搭配已经无法查看，请从今日搭配选择其他方案。"],
            stale: ["这套搭配已经更新", "当天内容已经更新，请从首页重新查看当前版本。"],
            unavailable: ["搭配详情暂时无法打开", "搭配详情还没有加载成功，请稍后再试。"],
          };
    const notice = notices[resolution.reason];
    const back =
      resolution.status === "detail-error" && !stale ? resolution.selection.selectedCard.href : "/";
    return (
      <main className="mini-client">
        <section className="mini-detail-body" role="status">
          <h1 className="mini-detail-heading">{notice?.[0]}</h1>
          <p>{notice?.[1]}</p>
          <a className="look-detail-button" href={withPublicChannelId(back, channelId)}>
            {stale
              ? "查看新的今日内容"
              : resolution.status === "detail-error"
                ? "返回今日搭配"
                : "返回今日颜色"}
          </a>
        </section>
      </main>
    );
  }
  const { selection } = resolution;
  const detail = resolution.status === "detail" ? resolution.detail : null;
  const backHref = withPublicChannelId(
    `/daily/${selection.fortuneDate}?expectedContentVersion=${encodeURIComponent(selection.contentVersion)}`,
    selection.channelId,
  );
  const selectedImage = detail ? selection.imagesByFormula.get(detail.formulaId) : undefined;
  return (
    <main className="mini-client" data-content-version={selection.contentVersion}>
      <OutfitAnalyticsReporter
        channelId={selection.channelId}
        contentVersion={selection.contentVersion}
        eventName={detail ? "view_look_detail" : "open_outfit_hub"}
        fortuneDate={selection.fortuneDate}
      />
      <nav className="mini-detail-nav">
        <a href={withPublicChannelId("/", selection.channelId)}>返回今日颜色</a>
        <span>{selection.fortuneDate}</span>
      </nav>
      <div className="mini-detail-body">
        <h1 className="mini-detail-heading">{detail ? "穿搭详情" : "当日穿搭示范"}</h1>
        {detail && selectedImage ? (
          <MiniLookCard
            expanded
            contentVersion={selection.contentVersion}
            card={{
              ...selectedImage,
              ...detail.coverImage,
              title: detail.title,
              scenarioLabel: detail.scenarioLabel,
              audienceLabel: detail.audienceLabel,
              items: detail.items.map((item) => ({
                categoryLabel: item.categoryLabel,
                description: item.description,
                color: {
                  colorCode: item.colorCode,
                  name: reviewedColorPalette[item.colorCode].name,
                },
              })),
            }}
            formula={selection.selectedCard}
            extra={
              <>
                {detail.detailImages.map((image) => (
                  <OutfitDetailImage
                    key={image.assetId}
                    image={image}
                    contentVersion={selection.contentVersion}
                    caption={image.altText}
                    eager={false}
                    items={selectedImage.items}
                  />
                ))}
                {detail.alternatives.length ? (
                  <section className="look-alternatives" aria-label="替换灵感">
                    <h2 className="look-block-title">替换灵感</h2>
                    {detail.alternatives.map((item, index) => (
                      <p className="look-item-description" key={index}>
                        {item.description}
                      </p>
                    ))}
                  </section>
                ) : null}
              </>
            }
          />
        ) : (
          selection.cards.map((card, index) => {
            const image = selection.imagesByFormula.get(card.formulaId);
            return image ? (
              <section
                role="region"
                aria-label={`${{ mono: "单色", dual: "双色", triple: "三色" }[card.kind]} · ${card.title}`}
                key={card.formulaId}
                data-content-version={selection.contentVersion}
                data-selected={card.formulaId === selection.selectedCard.formulaId}
              >
                <MiniLookCard
                  card={image}
                  formula={card}
                  contentVersion={selection.contentVersion}
                  expanded
                  eager={index === 0}
                />
                <a
                  className="look-detail-button"
                  href={withPublicChannelId(
                    `${card.href}&lookId=${encodeURIComponent(image.lookId)}&view=plan`,
                    selection.channelId,
                  )}
                >
                  查看{card.title}详情
                </a>
              </section>
            ) : (
              <section
                className="look-card"
                role="region"
                aria-label={`${{ mono: "单色", dual: "双色", triple: "三色" }[card.kind]} · ${card.title}`}
                data-content-version={selection.contentVersion}
                key={card.formulaId}
              >
                <div className="look-content">
                  <h2 className="look-title">{card.title}</h2>
                  <p>{card.scenarioLabel} · 配色参考</p>
                  {card.slots.map((slot) => (
                    <div key={slot.role}>
                      <strong>
                        {slot.roleLabel}
                        {slot.ratioPercent === null ? "" : ` ${slot.ratioPercent}%`}
                      </strong>
                      <div className="look-colors">
                        {slot.colors.map((color) => (
                          <ColorSwatch
                            key={color.colorCode}
                            colorCode={color.colorCode}
                            name={color.name}
                            value={reviewedColorPalette[color.colorCode].value}
                            isLight={reviewedColorPalette[color.colorCode].isLight}
                            compact
                          />
                        ))}
                      </div>
                      <p>{slot.garmentParts.join("、")}</p>
                    </div>
                  ))}
                  <p className="look-note">{card.description}</p>
                  <p>该方案图片暂未提供。</p>
                </div>
              </section>
            );
          })
        )}
        {!detail ? <p className="look-note">比例为穿搭参考，不是五行推算规则。</p> : null}
        {selection.shareHref ? (
          <FoundationAction
            fullWidth
            href={withPublicChannelId(selection.shareHref, selection.channelId)}
            indicator="→"
          >
            {detail ? "分享这套搭配" : "分享当日穿搭"}
          </FoundationAction>
        ) : null}
        <a className="look-detail-button" href={backHref}>
          返回所选日期 →
        </a>
      </div>
    </main>
  );
}
