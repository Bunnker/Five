"use client";

import {
  useId,
  useRef,
  useState,
  type KeyboardEvent,
  type ReactNode,
  type TouchEvent,
} from "react";
import type {
  CompleteTodayPageData,
  OutfitPreviewCardData,
  TodayImagePreviewCardData,
} from "../lib/today";
import { reviewedColorPalette } from "../lib/color-palette";
import { withPublicChannelId } from "../lib/channel-links";
import { tierGuidance } from "../lib/tier-guidance";
import { DateCalendar, PublicDateStrip } from "./public-date-navigation";
import { adjacentDate } from "../lib/public-calendar";
import { openPublicDate } from "../lib/client-navigation";
import type { PublicCalendarSummary } from "../lib/public-calendar-summary";
import { MiniProgramBrand } from "./mini-program-brand";
import { TodayShareAction } from "./today-share-action";
import { ReviewedImageFallback, useReviewedImageFailure } from "./reviewed-image";
import "./mini-program-content.css";

type Color = { colorCode: keyof typeof reviewedColorPalette; name: string };
export type ClientPreviewSurface = "mini-program" | "web";
export type MiniProgramViewData = Pick<
  CompleteTodayPageData,
  | "audience"
  | "content"
  | "daJiCard"
  | "ciJiCard"
  | "pingCard"
  | "attentionSection"
  | "basis"
  | "outfitPreviewSection"
  | "imagePreviewSection"
> &
  Partial<Pick<CompleteTodayPageData, "requestContext" | "publicContentContext" | "nextSteps">>;

function ColorLabel({ color }: { color: Color }) {
  const value = reviewedColorPalette[color.colorCode];
  return (
    <span className="look-color">
      <span
        aria-hidden="true"
        className={`look-color-dot${value.isLight ? " look-color-dot--light" : ""}`}
        style={{ backgroundColor: value.value }}
      />
      <span>{color.name}</span>
    </span>
  );
}

function OutfitThumbnail({
  card,
  contentVersion,
  index,
  selected,
  onSelect,
  onKeyDown,
}: {
  card: TodayImagePreviewCardData;
  contentVersion: string;
  index: number;
  selected: boolean;
  onSelect: () => void;
  onKeyDown: (event: KeyboardEvent<HTMLButtonElement>) => void;
}) {
  const { handleImageError, handleImageRef, imageFailed } = useReviewedImageFailure({
    assetId: card.assetId,
    contentVersion,
    url: card.url,
  });
  return (
    <button
      type="button"
      role="tab"
      aria-label={card.title}
      aria-selected={selected}
      tabIndex={selected ? 0 : -1}
      className={`fh-look-tab${selected ? " fh-look-tab-active" : ""}`}
      onClick={onSelect}
      onKeyDown={onKeyDown}
    >
      <span className="fh-look-thumb-photo">
        {imageFailed ? (
          <span className="fh-look-thumb-fallback">查看穿法</span>
        ) : (
          <img
            ref={handleImageRef}
            onError={handleImageError}
            src={card.url}
            alt=""
            aria-hidden="true"
            width={card.width}
            height={card.height}
            loading="lazy"
          />
        )}
      </span>
      <span className="fh-look-thumb-number">
        第{index + 1}套<span aria-hidden="true">{selected ? "✓" : ""}</span>
      </span>
      <span className="fh-look-thumb-title">{card.title.split("·")[0]}</span>
    </button>
  );
}

export function MiniLookCard({
  card,
  formula,
  contentVersion,
  expanded = false,
  onOpen,
  href,
  extra,
  eager = expanded,
}: {
  card: TodayImagePreviewCardData;
  formula: OutfitPreviewCardData | undefined;
  contentVersion: string;
  expanded?: boolean;
  onOpen?: () => void;
  href?: string;
  extra?: ReactNode;
  eager?: boolean;
}) {
  const { handleImageError, handleImageRef, imageFailed } = useReviewedImageFailure({
    assetId: card.assetId,
    contentVersion,
    url: card.url,
  });
  const slot =
    card.placement === "primary"
      ? "required_primary"
      : card.placement === "alternate"
        ? "required_alternative"
        : "optional";
  const colors = [
    ...new Map(card.items.map((item) => [item.color.colorCode, item.color])).values(),
  ];
  const photo = imageFailed ? (
    <div className="look-photo-fallback">
      <ReviewedImageFallback
        aiDisclosure={card.aiDisclosure}
        contentVersion={contentVersion}
        items={card.items}
        note="图片暂不可用，可参考单品搭配。"
      />
    </div>
  ) : (
    <img
      className="look-photo"
      loading={eager ? "eager" : "lazy"}
      ref={handleImageRef}
      onError={handleImageError}
      src={card.url}
      alt={card.altText}
      width={card.width}
      height={card.height}
    />
  );
  return (
    <article
      className={`look-card${expanded ? " look-card--detail" : ""}`}
      aria-label={card.title}
      data-content-version={contentVersion}
      data-look-id={card.lookId}
      data-placement={card.placement}
    >
      <div className="look-photo-shell" data-admin-selection-key={`image.${slot}`}>
        {expanded ? (
          photo
        ) : href ? (
          <a className="look-photo-button" href={href} aria-label={`查看${card.title}穿搭详情`}>
            {photo}
          </a>
        ) : (
          <button
            type="button"
            className="look-photo-button"
            onClick={onOpen}
            aria-label={`查看${card.title}穿搭详情`}
          >
            {photo}
          </button>
        )}
        {!imageFailed && card.aiDisclosure ? (
          <span className="look-ai-tag">{card.aiDisclosure}</span>
        ) : null}
      </div>
      <div className="look-content">
        <header className="look-heading">
          <h3 className="look-title" data-admin-selection-key={`formula.${card.formulaId}.title`}>
            {card.title}
          </h3>
          <div className="look-tags">
            <span className="look-scenario">{card.scenarioLabel}</span>
            {card.audienceLabel ? (
              <span className="look-audience">{card.audienceLabel}</span>
            ) : null}
          </div>
          {formula && formula.title !== card.title ? (
            <p
              className="look-note"
              data-admin-selection-key={`formula.${formula.formulaId}.title`}
            >
              {formula.title}
            </p>
          ) : null}
        </header>
        {expanded ? (
          <>
            <section className="look-reference" aria-label="颜色比例与位置">
              <h3 className="look-block-title">配色参考</h3>
              <div className="look-colors">
                {colors.map((color) => (
                  <ColorLabel color={color} key={color.colorCode} />
                ))}
              </div>
              {formula?.slots.map((part) => (
                <div className="look-ratio-row" key={part.role}>
                  <span>
                    {part.roleLabel}
                    {part.ratioPercent === null ? "" : ` ${part.ratioPercent}%`}
                  </span>
                  <span>{part.colors.map((color) => color.name).join("、")}</span>
                  <span>{part.garmentParts.join("、")}</span>
                </div>
              ))}
            </section>
            <section className="look-parts" aria-label="单品说明">
              <h3 className="look-block-title">颜色用在哪</h3>
              {card.items.map((item, index) => (
                <div className="look-part" key={`${item.categoryLabel}-${index}`}>
                  <div className="look-part-row">
                    <strong className="look-part-name">{item.categoryLabel}</strong>
                    <ColorLabel color={item.color} />
                  </div>
                  {item.description ? (
                    <p className="look-item-description">{item.description}</p>
                  ) : null}
                </div>
              ))}
            </section>
            {extra}
            {formula?.description ? (
              <p
                className="look-note"
                data-admin-selection-key={`formula.${formula.formulaId}.disclaimer`}
              >
                {formula.description}
              </p>
            ) : null}
          </>
        ) : (
          <>
            <div className="look-summary-items">
              {card.items.map((item, index) => (
                <span className="look-summary-item" key={`${item.categoryLabel}-${index}`}>
                  {item.color.name} · {item.categoryLabel}
                </span>
              ))}
            </div>
            {href ? (
              <a className="look-detail-button" href={href}>
                <span>查看穿搭详情</span>
                <span aria-hidden="true">→</span>
              </a>
            ) : (
              <button type="button" className="look-detail-button" onClick={onOpen}>
                <span>查看穿搭详情</span>
                <span aria-hidden="true">→</span>
              </button>
            )}
          </>
        )}
      </div>
    </article>
  );
}

export function MiniProgramContent({
  calendarSummary,
  today,
  channelId = "organic",
  interactiveShare = true,
  surface = "web",
}: {
  calendarSummary?: PublicCalendarSummary | null;
  today: MiniProgramViewData;
  channelId?: string;
  interactiveShare?: boolean;
  surface?: ClientPreviewSurface;
}) {
  const labelId = useId();
  const touchStart = useRef<{ x: number; y: number } | null>(null);
  const [screen, setScreen] = useState<"home" | "calendar">("home");
  const [expandedTier, setExpandedTier] = useState("");
  const [chosenLookId, setChosenLookId] = useState<string | null>(null);
  const [detailId, setDetailId] = useState<string | null>(null);
  const [portraitFailed, setPortraitFailed] = useState(false);
  const outfits = useRef<HTMLElement>(null);
  const { calendar, fortuneDate: date, colorBasis } = today.content;
  const version = today.daJiCard.contentVersion;
  const audience =
    today.audience === "women" || today.audience === "men" ? today.audience : undefined;
  const shareQuery = new URLSearchParams(
    (
      today.nextSteps?.shareHref ??
      `/share?fortuneDate=${date}&expectedContentVersion=${encodeURIComponent(version)}`
    ).split("?")[1],
  );
  if (audience !== undefined) shareQuery.set("audience", audience);
  const shareHref = `/share?${shareQuery.toString()}`;
  const imageSection = today.imagePreviewSection;
  const cards = imageSection.contentVersion === version ? imageSection.cards : [];
  const active = cards.find((card) => card.lookId === chosenLookId) ?? cards[0];
  const detail = cards.find((card) => card.lookId === detailId);
  const tiers = [today.daJiCard, today.ciJiCard, today.pingCard, ...today.attentionSection.groups];
  const formulaFor = (card: TodayImagePreviewCardData) =>
    today.outfitPreviewSection.cards.find((formula) => formula.formulaId === card.formulaId);
  const helpHref = withPublicChannelId(
    `/help?${new URLSearchParams({ fortuneDate: date, expectedContentVersion: version })}`,
    channelId,
  );
  const detailHref = (card: TodayImagePreviewCardData) =>
    withPublicChannelId(
      `${formulaFor(card)?.href ?? today.nextSteps?.outfitsHref ?? "/outfits"}&lookId=${encodeURIComponent(card.lookId)}&view=plan`,
      channelId,
    );
  const dateText = date.replace(
    /^(\d+)-(\d+)-(\d+)$/,
    (_, year: string, month: string, day: string) => `${year}年${Number(month)}月${Number(day)}日`,
  );
  const ganzhi = [
    calendar.ganzhiYear ? `${calendar.ganzhiYear}年` : "",
    calendar.ganzhiMonth ? `${calendar.ganzhiMonth}月` : "",
    `${calendar.ganzhiDay}日`,
  ]
    .filter(Boolean)
    .join(" ");
  const element = colorBasis?.elementLabel ?? calendar.dayElementLabel;
  const civilDate = today.requestContext?.civilDate ?? calendarSummary?.requestContext.civilDate;
  function startHomeSwipe(event: TouchEvent<HTMLDivElement>) {
    touchStart.current =
      interactiveShare && screen === "home" && event.touches.length === 1
        ? { x: event.touches[0]!.clientX, y: event.touches[0]!.clientY }
        : null;
  }
  function finishHomeSwipe(event: TouchEvent<HTMLDivElement>) {
    const start = touchStart.current;
    touchStart.current = null;
    const end = event.changedTouches[0];
    if (!start || !end || !civilDate || screen !== "home") return;
    const dx = end.clientX - start.x;
    const dy = end.clientY - start.y;
    if (Math.abs(dx) <= 45 || Math.abs(dx) <= Math.abs(dy) * 1.5) return;
    const tomorrow = adjacentDate(civilDate, 1);
    const next =
      dx < 0 && date === civilDate ? tomorrow : dx > 0 && date === tomorrow ? civilDate : null;
    if (next) openPublicDate(withPublicChannelId(`/daily/${next}`, channelId));
  }
  function showOutfits() {
    setScreen("home");
    outfits.current?.scrollIntoView({ block: "start" });
  }
  const home = (
    <>
      <>
        {today.publicContentContext?.advancedFromCivilDate ? (
          <p className="fh-notice" role="status">
            明日建议已更新
          </p>
        ) : null}
      </>
      {interactiveShare ? (
        <PublicDateStrip
          initialSummary={calendarSummary}
          date={date}
          element={element}
          channelId={channelId}
          civilDate={civilDate}
        />
      ) : (
        <div className="fh-date-scroll">
          <div className="fh-date-strip">
            <button
              type="button"
              className="fh-day fh-day-active"
              onClick={() => setScreen("calendar")}
              aria-label={`${date} ${element}日`}
            >
              <span className="fh-day-label">所选</span>
              <span className="fh-day-number">{Number(date.slice(-2))}</span>
              <span className="fh-day-status">{element}</span>
            </button>
          </div>
        </div>
      )}
      <section
        className={`fh-hero${portraitFailed ? " fh-hero-fallback" : ""}`}
        aria-label="本日日期与宜穿配色"
      >
        <div className="fh-hero-scene">
          <div className="fh-portrait-frame">
            <img
              className="fh-portrait"
              src={
                portraitFailed
                  ? "/five-native/guose-landscape.jpg"
                  : "/five-native/portrait-album-reference.jpg"
              }
              alt="人物与青绿山水"
              onError={() => setPortraitFailed(true)}
            />
            <div className="fh-frame-caption" aria-label="题签：以色补运，以衣养福">
              <span className="fh-caption-text">以色补运</span>
              <span className="fh-caption-gap" />
              <span className="fh-caption-text">以衣养福</span>
            </div>
          </div>
          <div className="fh-hero-copy">
            <div className="fh-hero-meta" data-admin-selection-key="calendar.summary">
              <div className="fh-date-lines">
                <div
                  className="fh-gregorian-line"
                  aria-label={`${dateText} ${calendar.weekdayText}`}
                >
                  <span className="fh-date-value">{dateText}</span>
                  <span className="fh-weekday">{calendar.weekdayText.replace("星期", "周")}</span>
                </div>
                <div className="fh-subdate-row">
                  <span className="fh-lunar">农历：{calendar.lunarDateText}</span>
                </div>
                <div className="fh-ganzhi">{ganzhi}</div>
                {colorBasis?.mode === "manual" ? (
                  <div className="fh-ganzhi fh-basis-notice">
                    人工配色依据 · 历法日五行为{calendar.dayElementLabel}
                  </div>
                ) : null}
              </div>
              <span className="fh-date-divider" />
              <div
                className="fh-elem-tag"
                role="heading"
                aria-level={2}
                aria-label={
                  colorBasis?.mode === "manual"
                    ? `本日配色依据${element}，人工调整`
                    : `${interactiveShare && today.requestContext ? "今日" : "当日"}${element}日`
                }
              >
                <span className="fh-elem-char">{element}</span>
                <span className="fh-elem-sub">{colorBasis?.mode === "manual" ? "配色" : "日"}</span>
              </div>
            </div>
            <div className="fh-heritage" aria-label="三世易学传承，正统五行择色，宜色纳福开运">
              {["三世易学传承", "正统五行择色", "宜色纳福开运"].map((line, index) => (
                <div className="fh-callig-wrap" key={line}>
                  {index ? <span className="visually-hidden">，</span> : null}
                  <span className="fh-callig-col">{line}</span>
                </div>
              ))}
            </div>
            <div className="fh-plaque">
              <span className="fh-palette-title">当日宜穿</span>
            </div>
          </div>
        </div>
        <div className="fh-palette">
          {today.daJiCard.colors.map((color) => (
            <div className="fh-swatch" key={color.colorCode}>
              <span className="fh-swatch-ring" aria-hidden="true">
                <span
                  className="fh-swatch-circle"
                  style={{ backgroundColor: reviewedColorPalette[color.colorCode].value }}
                />
              </span>
              <span className="fh-swatch-name">{color.name}</span>
            </div>
          ))}
        </div>
      </section>
      <div className="fh-page-motto">
        <span />
        <div>顺应五行 · 日有所宜</div>
        <span />
      </div>
      <div className="fh-date-toolbar">
        <div className="fh-toolbar-copy">
          <span className="fh-month">
            {date.slice(0, 4)}年{Number(date.slice(5, 7))}月
          </span>
          <p className="fh-policy">
            {!interactiveShare
              ? "所选日期预览"
              : today.publicContentContext?.advancedFromCivilDate
                ? "已更新下一日期内容"
                : today.requestContext
                  ? "当前已公开内容"
                  : "所选日期 · 已公开内容"}
          </p>
        </div>
        <button type="button" className="fh-back-today" onClick={() => setScreen("calendar")}>
          穿衣日历
        </button>
      </div>
      <header className="fh-section-head">
        <div>
          <span className="fh-small-seal">色</span>
          <h2 className="fh-section-title">穿衣配色</h2>
        </div>
        <span className="fh-section-meta">完整五档</span>
      </header>
      {tiers.map((tier, index) => {
        const guide = tierGuidance(
          tier,
          today.daJiCard.colors[0]?.name ?? "首选色",
          date === today.requestContext?.civilDate,
        );
        const open = expandedTier === tier.tierCode;
        return (
          <section
            className={`fh-tier fh-tier-${tier.tierCode}`}
            data-content-version={version}
            aria-labelledby={`${labelId}-${tier.tierCode}`}
            data-admin-selection-key={`tier.${tier.tierCode}.explanation`}
            key={tier.tierCode}
          >
            <div className="fh-tier-header">
              <div className="fh-tier-identity">
                <span
                  className="fh-tier-number"
                  aria-label={`第 ${index + 1} 档`}
                  data-admin-selection-key={`tier.${tier.tierCode}.algorithm`}
                >
                  {String(index + 1).padStart(2, "0")}
                </span>
                <h3 className="fh-tier-badge" id={`${labelId}-${tier.tierCode}`}>
                  {tier.algorithmLabel}
                </h3>
                <span className="fh-tier-element">{tier.elementLabel}行色</span>
              </div>
              {index < 3 ? (
                <button
                  type="button"
                  className="fh-tier-action"
                  data-preview-navigation
                  aria-label={`查看${tier.algorithmLabel}档穿法`}
                  onClick={showOutfits}
                >
                  看穿法<span aria-hidden="true">›</span>
                </button>
              ) : null}
            </div>
            <div className="fh-tier-colors" role="list" aria-label={`${tier.algorithmLabel}颜色`}>
              {tier.colors.map((color) => (
                <span className="fh-tier-color" role="listitem" key={color.colorCode}>
                  <span
                    aria-hidden="true"
                    className={`fh-tier-dot${reviewedColorPalette[color.colorCode].isLight ? " fh-tier-dot-light" : ""}`}
                    style={{ backgroundColor: reviewedColorPalette[color.colorCode].value }}
                  />
                  <span>{color.name}</span>
                </span>
              ))}
            </div>
            <p
              className="fh-tier-rule"
              data-admin-selection-key={`tier.${tier.tierCode}.explanation`}
            >
              {tier.explanation}
            </p>
            <div
              className="fh-tier-guide"
              data-admin-selection-key={`tier.${tier.tierCode}.explanation`}
            >
              <button
                type="button"
                className="fh-tier-toggle"
                data-preview-navigation
                aria-label={`${tier.algorithmLabel}搭配建议`}
                aria-expanded={open}
                onClick={() => setExpandedTier(open ? "" : tier.tierCode)}
              >
                <span>{open ? "搭配建议" : guide.summary}</span>
                <span className="fh-tier-toggle-end">{open ? "收起 ⌃" : "⌄"}</span>
              </button>
              {open ? (
                <div className="fh-tier-advice">
                  <p>{guide.advice}</p>
                </div>
              ) : null}
            </div>
          </section>
        );
      })}
      <section className="fh-basis-card">
        <h2 className="fh-basis-title">推算依据 · 传统历法</h2>
        {today.basis.steps.map((step) => (
          <p className="fh-basis-step" key={step}>
            {step}
          </p>
        ))}
        <p className="fh-basis-disclaimer" data-admin-selection-key="basis.disclaimer">
          {today.basis.disclaimer}
        </p>
      </section>
      <section className="fh-outfits" id="native-outfits" ref={outfits}>
        <header className="fh-section-head">
          <div>
            <span className="fh-small-seal">衣</span>
            <h2 className="fh-section-title">当日穿搭示范</h2>
          </div>
          <span className="fh-section-meta">{cards.length}套参考</span>
        </header>
        {cards.length > 0 && cards.length < 3 ? (
          <p className="fh-basis-disclaimer">当前提供{cards.length}套穿搭，其他方案待补充。</p>
        ) : null}
        {active ? (
          <>
            <p className="fh-look-guide">点选小图，查看完整穿搭</p>
            <div className="fh-look-tabs">
              <div className="fh-look-tabs-inner" role="tablist" aria-label="选择穿搭方案">
                {cards.map((card, index) => (
                  <OutfitThumbnail
                    key={`${version}:${card.lookId}`}
                    card={card}
                    contentVersion={version}
                    index={index}
                    selected={active.lookId === card.lookId}
                    onSelect={() => setChosenLookId(card.lookId)}
                    onKeyDown={(event) => {
                      const next =
                        event.key === "ArrowRight"
                          ? (index + 1) % cards.length
                          : event.key === "ArrowLeft"
                            ? (index + cards.length - 1) % cards.length
                            : event.key === "Home"
                              ? 0
                              : event.key === "End"
                                ? cards.length - 1
                                : null;
                      if (next === null) return;
                      event.preventDefault();
                      setChosenLookId(cards[next]!.lookId);
                      const choices =
                        event.currentTarget.parentElement?.querySelectorAll<HTMLButtonElement>(
                          "button",
                        );
                      choices?.item(next).focus();
                    }}
                  />
                ))}
              </div>
            </div>
            <MiniLookCard
              key={`${version}:${active.lookId}`}
              card={active}
              formula={formulaFor(active)}
              contentVersion={version}
              {...(surface === "web" && interactiveShare
                ? { href: detailHref(active) }
                : { onOpen: () => setDetailId(active.lookId) })}
            />
          </>
        ) : (
          <div className="fh-outfits-empty">
            <strong>穿搭示范待更新</strong>
            <p>当前可参考下方已保存的穿法，图片尚待补充。</p>
            {today.outfitPreviewSection.cards.map((formula) => (
              <section className="look-reference" key={formula.formulaId}>
                <h3
                  className="look-title"
                  data-admin-selection-key={`formula.${formula.formulaId}.title`}
                >
                  {formula.title}
                </h3>
                <p data-admin-selection-key={`formula.${formula.formulaId}.disclaimer`}>
                  {formula.description}
                </p>
                <div className="look-colors">
                  {formula.slots
                    .flatMap((slot) => slot.colors)
                    .map((color, index) => (
                      <ColorLabel key={index} color={color} />
                    ))}
                </div>
              </section>
            ))}
          </div>
        )}
      </section>
      <nav className="mini-footer-links" aria-label="说明与分享">
        <a href={helpHref}>使用说明与反馈</a>
        {surface === "web" ? (
          <a href={withPublicChannelId(shareHref, channelId)}>分享与海报</a>
        ) : null}
      </nav>
    </>
  );
  return (
    <div
      className="mini-client fh-page"
      data-client-surface={surface}
      data-content-version={version}
    >
      {detail ? (
        <>
          <nav className="mini-detail-nav">
            <button type="button" onClick={() => setDetailId(null)}>
              ← 返回配色
            </button>
            <span>
              {date} · {calendar.weekdayText}
            </span>
          </nav>
          <div className="mini-detail-body">
            <h2 className="mini-detail-heading">穿搭详情</h2>
            <MiniLookCard
              card={detail}
              formula={formulaFor(detail)}
              contentVersion={version}
              expanded
            />
            <p className="fh-basis-disclaimer">{today.basis.disclaimer}</p>
          </div>
        </>
      ) : (
        <>
          <header className="fh-header">
            <MiniProgramBrand />
            <div className="fh-header-actions">
              {surface === "web" ? (
                <>
                  <TodayShareAction
                    audience={audience}
                    label={today.requestContext ? "分享今天" : "分享所选日期穿搭"}
                    channelId={channelId}
                    enabled={interactiveShare}
                    contentVersion={version}
                    fortuneDate={date}
                    shareOptionsHref={withPublicChannelId(shareHref, channelId)}
                  />
                  <a className="fh-auth" href={helpHref}>
                    说明
                  </a>
                </>
              ) : (
                <>
                  <button
                    type="button"
                    className="mini-share-preview"
                    data-admin-selection-key="share.copy"
                    aria-label="选择分享文案"
                  >
                    <svg
                      viewBox="0 0 24 24"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="1.5"
                      aria-hidden="true"
                    >
                      <circle cx="5" cy="12" r="2" />
                      <circle cx="18" cy="5" r="2" />
                      <circle cx="18" cy="19" r="2" />
                      <path d="m7 11 9-5M7 13l9 5" />
                    </svg>
                  </button>
                  <span className="fh-auth" title="登录状态需在原生小程序核对">
                    微信登录
                  </span>
                </>
              )}
            </div>
          </header>
          <div
            className="fh-content"
            onTouchStart={startHomeSwipe}
            onTouchEnd={finishHomeSwipe}
            onTouchCancel={() => {
              touchStart.current = null;
            }}
          >
            {screen === "home" ? (
              home
            ) : (
              <DateCalendar
                date={date}
                element={element}
                onBack={() => setScreen("home")}
                browse={interactiveShare}
                channelId={channelId}
              />
            )}
          </div>
          <nav className="fh-tabbar" aria-label="内容导航">
            <button
              type="button"
              className={screen === "home" ? "fh-tab-active" : ""}
              onClick={() => setScreen("home")}
            >
              <span className="fh-home-icon" />
              <span>首页</span>
            </button>
            <button
              type="button"
              className={screen === "calendar" ? "fh-tab-active" : ""}
              onClick={() => setScreen("calendar")}
            >
              <span className="fh-calendar-icon" />
              <span>日历</span>
            </button>
            {surface === "mini-program" ? (
              <span className="fh-native-mine" title="收藏和登录需在小程序使用">
                ♡<span>我的</span>
              </span>
            ) : (
              <a href={helpHref}>
                <span>?</span>
                <span>说明</span>
              </a>
            )}
          </nav>
        </>
      )}
    </div>
  );
}
