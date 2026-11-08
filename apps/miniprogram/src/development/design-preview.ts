import type { ContentView } from "../lib/content";
import type { HomeAccess, HomeDate } from "../lib/home-model";
import { designPreviewViews } from "./design-preview-data";

export const designPreviewAnchor = "2026-08-09";
const preparingDate = "2026-08-14";

// 此函数仅投影固定设计夹具，不推算日历，也不表示真实发布或购买权益。
export function getDesignPreviewView(date: string, lookId?: string): ContentView | null {
  if (date === preparingDate) return null;
  const view = designPreviewViews.find((item) => item.date === date);
  if (!view) return null;
  const selectedLook = lookId ? view.looks.find((look) => look.lookId === lookId) : null;
  if (lookId && !selectedLook) return null;
  return { ...view, selectedLook: selectedLook ?? null };
}

export class DesignPreview {
  selected = designPreviewAnchor;
  afternoon = false;
  member = false;
  private unlocked = new Set<string>();

  access(date = this.selected): HomeAccess {
    const index = designPreviewViews.findIndex((view) => view.date === date);
    if (index < 0) return "unavailable";
    if (date === preparingDate) return "preparing";
    if (index === 0 || (index === 1 && this.afternoon)) return "free";
    if (this.member || this.unlocked.has(date)) return "unlocked";
    return index === 1 ? "soon" : "locked";
  }

  dates(): HomeDate[] {
    return designPreviewViews.map((view, index) => {
      const access = this.access(view.date);
      return {
        date: view.date,
        day: Number(view.date.slice(8)),
        label:
          index === 0
            ? "今天"
            : index === 1
              ? "明天"
              : index === 2
                ? "后天"
                : view.calendar.weekdayText,
        access,
        element: view.colorBasis?.elementLabel ?? view.calendar.dayElementLabel,
      };
    });
  }

  select(date: string): boolean {
    if (!designPreviewViews.some((view) => view.date === date)) return false;
    this.selected = date;
    return true;
  }

  step(delta: number): void {
    const index = designPreviewViews.findIndex((view) => view.date === this.selected);
    const next = designPreviewViews[index + delta];
    if (next) this.selected = next.date;
  }

  unlock(): void {
    if (this.access() === "locked" || this.access() === "soon") this.unlocked.add(this.selected);
  }

  view(): ContentView | null {
    const access = this.access();
    return access === "free" || access === "unlocked" ? getDesignPreviewView(this.selected) : null;
  }

  paletteTitle(): string {
    const index = designPreviewViews.findIndex((view) => view.date === this.selected);
    return index === 0 ? "今日宜穿" : index === 1 ? "明日宜穿" : "当日宜穿";
  }
}
