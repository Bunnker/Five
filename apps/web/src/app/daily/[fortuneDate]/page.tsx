import { headers } from "next/headers";

import {
  MiniProgramContent,
  type MiniProgramViewData,
} from "../../../components/mini-program-content";
import { MiniProgramBrand } from "../../../components/mini-program-brand";
import { DateCalendar } from "../../../components/public-date-navigation";
import { parsePublicChannelId } from "../../../lib/channel-links";
import { calendarForwardWeek, calendarWeek, isCalendarDate } from "../../../lib/public-calendar";
import {
  loadCalendarSummary,
  type PublicCalendarSummary,
} from "../../../lib/public-calendar-summary";
import { getPublicApiOrigin } from "../../../lib/public-api-client";
import { loadDailyResult, type DailyLandingData, type LoadDailyResult } from "../../../lib/daily";
import { DailyAnalyticsReporter } from "./daily-analytics-reporter";

export const dynamic = "force-dynamic";
type SearchParamValue = string | string[] | undefined;
interface DailyPageProps {
  params: Promise<{ fortuneDate: string }>;
  searchParams: Promise<{
    channelId?: SearchParamValue;
    expectedContentVersion?: SearchParamValue;
    referralId?: SearchParamValue;
    referralKind?: SearchParamValue;
    audience?: SearchParamValue;
  }>;
}
const ANALYTICS_ID_PATTERN = /^[-A-Za-z0-9_:.]{16,128}$/u;
async function serverCalendar(start: string, end: string) {
  return loadCalendarSummary(start, end, async (path) => {
    const started = Date.now();
    const response = await fetch(new URL(path, getPublicApiOrigin()), {
      cache: "no-store",
      signal: AbortSignal.timeout(3_000),
    });
    return {
      status: response.status,
      data: await response.json(),
      headers: Object.fromEntries(response.headers.entries()),
      elapsedMs: Math.abs(Date.now() - started),
    };
  });
}
function analyticsReferralId(value: SearchParamValue): string | null {
  return typeof value === "string" && ANALYTICS_ID_PATTERN.test(value) ? value : null;
}
function completeDaily(
  daily: DailyLandingData | null,
): daily is DailyLandingData & MiniProgramViewData {
  return Boolean(
    daily?.daJiCard &&
    daily.ciJiCard &&
    daily.pingCard &&
    daily.attentionSection &&
    daily.basis &&
    daily.outfitPreviewSection &&
    daily.imagePreviewSection,
  );
}
function DailyLandingContent({
  fortuneDate,
  channelId,
  landingEventName,
  referralId,
  result,
  sourceContentVersion,
  calendarSummary,
}: {
  fortuneDate: string;
  channelId: string;
  landingEventName: "poster_landing_view" | "share_link_landing_view";
  referralId: string | null;
  result: LoadDailyResult;
  sourceContentVersion: string | null;
  calendarSummary?: PublicCalendarSummary | null;
}) {
  const daily = result.kind === "ready" ? result.daily : null;
  if (!completeDaily(daily))
    return (
      <main className="five-client-page">
        <div className="mini-client">
          <header className="fh-header">
            <MiniProgramBrand />
            <a className="fh-auth" href="/" aria-label="查看今日参考">
              当前内容
            </a>
          </header>
          <section className="fh-state" role="status">
            <p className="fh-state-title">
              {result.kind === "expired" ? "历史内容已下线" : "该日期内容暂时无法查看"}
            </p>
            <p>{fortuneDate}</p>
            <p className="fh-state-desc">
              {result.kind === "expired"
                ? "这份分享已超过公开保留期，可以主动查看今日内容。"
                : "这一天暂时没有可查看的穿搭内容，可选择其他日期，也可稍后再试。"}
            </p>
            <a className="fh-back-today" href="/">
              回到今日参考
            </a>
          </section>
          {isCalendarDate(fortuneDate) ? (
            <DateCalendar date={fortuneDate} channelId={channelId} />
          ) : null}
        </div>
      </main>
    );

  const contentVersion = daily.daJiCard.contentVersion;
  return (
    <main className="five-client-page">
      <DailyAnalyticsReporter
        channelId={channelId}
        contentVersion={contentVersion}
        eventName="view_daily_look"
        fortuneDate={daily.content.fortuneDate}
        referralId={null}
        sourceContentVersion={null}
      />
      {referralId === null ? null : (
        <DailyAnalyticsReporter
          channelId={channelId}
          contentVersion={contentVersion}
          eventName={landingEventName}
          fortuneDate={daily.content.fortuneDate}
          referralId={referralId}
          sourceContentVersion={sourceContentVersion}
        />
      )}
      {daily.versionChanged ? (
        <aside className="daily-version-notice" role="status">
          <strong>这份日期内容已更新</strong>
          <span>以下展示该日期当前可公开版本。</span>
        </aside>
      ) : null}
      <MiniProgramContent
        key={`${fortuneDate}:${contentVersion}`}
        today={daily}
        channelId={channelId}
        calendarSummary={calendarSummary}
      />
    </main>
  );
}
export default async function DailyPage({ params, searchParams }: DailyPageProps) {
  const [route, query, requestHeaders] = await Promise.all([params, searchParams, headers()]);
  const expectedContentVersion = query.expectedContentVersion;
  if (
    (expectedContentVersion !== undefined && typeof expectedContentVersion !== "string") ||
    (query.audience !== undefined &&
      query.audience !== "all" &&
      query.audience !== "women" &&
      query.audience !== "men")
  ) {
    return (
      <DailyLandingContent
        fortuneDate={route.fortuneDate}
        channelId="organic"
        landingEventName="share_link_landing_view"
        referralId={null}
        result={{ kind: "unavailable" }}
        sourceContentVersion={null}
      />
    );
  }
  const [result, anchor] = await Promise.all([
    loadDailyResult({
      expectedContentVersion: expectedContentVersion ?? null,
      fortuneDate: route.fortuneDate,
      requestId: requestHeaders.get("x-request-id"),
      ...(query.audience === undefined ? {} : { audience: query.audience }),
    }),
    serverCalendar(route.fortuneDate, route.fortuneDate),
  ]);
  const civilDate = anchor?.summary.requestContext.civilDate;
  const week =
    civilDate && route.fortuneDate >= civilDate
      ? calendarForwardWeek(civilDate)
      : calendarWeek(route.fortuneDate);
  const calendar = week.length === 7 ? await serverCalendar(week[0]!, week[6]!) : null;
  const channelId = parsePublicChannelId(query.channelId);
  const referralId = analyticsReferralId(query.referralId);
  const referralKind = query.referralKind;
  const hasValidReferralKind = referralKind === undefined || referralKind === "poster";
  const hasValidShareAttribution =
    channelId !== null && referralId !== null && hasValidReferralKind;
  return (
    <DailyLandingContent
      fortuneDate={route.fortuneDate}
      channelId={channelId ?? "organic"}
      landingEventName={
        referralKind === "poster" ? "poster_landing_view" : "share_link_landing_view"
      }
      referralId={hasValidShareAttribution ? referralId : null}
      result={result}
      calendarSummary={calendar?.summary}
      sourceContentVersion={hasValidShareAttribution ? (expectedContentVersion ?? null) : null}
    />
  );
}
