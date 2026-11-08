"use client";

import type { MouseEvent } from "react";

import type { CompleteTodayPageData } from "../lib/today";
import type { PublicCalendarSummary } from "../lib/public-calendar-summary";
import { TodayPageContent } from "./today-page-content";
import type { ClientPreviewSurface } from "./mini-program-content";

export interface DailyExperienceViewProps {
  calendarSummary?: PublicCalendarSummary | null;
  channelId?: string | undefined;
  mode?: "admin-preview" | "public" | undefined;
  onSelectionChange?: ((selectionKey: string) => void) | undefined;
  today: CompleteTodayPageData;
  surface?: ClientPreviewSurface;
}

export function DailyExperienceView({
  calendarSummary,
  channelId = "organic",
  mode = "public",
  onSelectionChange,
  today,
  surface = mode === "admin-preview" ? "mini-program" : "web",
}: DailyExperienceViewProps) {
  function selectAdminObject(event: MouseEvent<HTMLDivElement>): void {
    const target = event.target;
    if (!(target instanceof Element)) return;
    if (target.closest("[data-preview-navigation]")) return;
    const isAdminPreview = mode === "admin-preview" || onSelectionChange !== undefined;
    if (isAdminPreview && target.closest("a") !== null) event.preventDefault();
    if (onSelectionChange === undefined) return;
    const selectable = target.closest<HTMLElement>("[data-admin-selection-key]");
    const selectionKey = selectable?.dataset.adminSelectionKey;
    if (selectionKey === undefined) return;
    if (isAdminPreview) event.preventDefault();
    onSelectionChange(selectionKey);
  }

  return (
    <div className="daily-experience-view" onClick={selectAdminObject}>
      <TodayPageContent
        calendarSummary={calendarSummary}
        channelId={channelId}
        interactiveShare={mode === "public" && onSelectionChange === undefined}
        today={today}
        surface={surface}
      />
    </div>
  );
}
