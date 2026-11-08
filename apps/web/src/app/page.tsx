import { headers } from "next/headers";

import { TodayPageState } from "../components/today-page-state";
import { parsePublicChannelId } from "../lib/channel-links";
import { calendarForwardWeek } from "../lib/public-calendar";
import { loadCalendarSummary } from "../lib/public-calendar-summary";
import { getPublicApiOrigin } from "../lib/public-api-client";
import { loadTodayResult } from "../lib/today";

export const dynamic = "force-dynamic";

type SearchParamValue = string | string[] | undefined;

interface HomePageProps {
  searchParams: Promise<{
    channelId?: SearchParamValue;
  }>;
}

export default async function HomePage({ searchParams }: HomePageProps) {
  const [query, requestHeaders] = await Promise.all([searchParams, headers()]);
  const requestId = requestHeaders.get("x-request-id");
  const result = await loadTodayResult({ requestId });
  const week =
    result.kind === "ready"
      ? calendarForwardWeek(result.snapshot.data.requestContext.civilDate)
      : [];
  const calendarSummary =
    week.length === 7
      ? (
          await loadCalendarSummary(week[0]!, week[6]!, async (path) => {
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
          })
        )?.summary
      : null;

  return (
    <TodayPageState
      calendarSummary={calendarSummary}
      channelId={parsePublicChannelId(query.channelId) ?? "organic"}
      result={result}
    />
  );
}
