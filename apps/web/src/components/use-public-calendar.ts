"use client";
import { useEffect, useState } from "react";
import { loadCalendarSummary, type PublicCalendarSummary } from "../lib/public-calendar-summary";
export function usePublicCalendar(
  start: string,
  end: string,
  enabled = true,
  initialSummary?: PublicCalendarSummary | null,
) {
  const [summary, setSummary] = useState<PublicCalendarSummary | null>(initialSummary ?? null);
  useEffect(() => {
    if (!enabled) return;
    let alive = true,
      sequence = 0;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const refresh = async () => {
      const request = ++sequence;
      clearTimeout(timer);
      if (document.hidden) return;
      const result = await loadCalendarSummary(start, end, async (path) => {
        const began = Date.now(); // Relative transport latency only, never a business date.
        const response = await fetch(path, { cache: "no-store" });
        const data: unknown = await response.json();
        return {
          status: response.status,
          data,
          headers: Object.fromEntries(response.headers.entries()),
          elapsedMs: Math.abs(Date.now() - began),
        };
      });
      if (!alive || request !== sequence || document.hidden) return;
      setSummary(result?.summary ?? null);
      timer = setTimeout(() => void refresh(), result?.ttlMs ?? 15000);
    };
    const visible = () => void refresh();
    document.addEventListener("visibilitychange", visible);
    void refresh();
    return () => {
      alive = false;
      sequence++;
      clearTimeout(timer);
      document.removeEventListener("visibilitychange", visible);
    };
  }, [start, end, enabled]);
  return summary?.startDate === start && summary.endDate === end ? summary : null;
}
