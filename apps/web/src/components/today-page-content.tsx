import { MiniProgramContent, type ClientPreviewSurface } from "./mini-program-content";
import { parsePublicChannelId } from "../lib/channel-links";
import type { CompleteTodayPageData } from "../lib/today";
import type { PublicCalendarSummary } from "../lib/public-calendar-summary";

export interface TodayPageContentProps {
  calendarSummary?: PublicCalendarSummary | null;
  channelId?: string;
  interactiveShare?: boolean;
  surface?: ClientPreviewSurface;
  today: CompleteTodayPageData;
}

export function TodayPageContent({
  calendarSummary,
  channelId = "organic",
  interactiveShare = true,
  surface = "web",
  today,
}: TodayPageContentProps) {
  return (
    <main className="five-client-page">
      <MiniProgramContent
        calendarSummary={calendarSummary}
        key={`${today.content.fortuneDate}:${today.daJiCard.contentVersion}`}
        today={today}
        channelId={parsePublicChannelId(channelId) ?? "organic"}
        interactiveShare={interactiveShare}
        surface={surface}
      />
    </main>
  );
}
