"use client";

import { useState } from "react";
import {
  adjacentMonth,
  calendarForwardWeek,
  calendarMonth,
  calendarWeek,
} from "../lib/public-calendar";
import { usePublicCalendar } from "./use-public-calendar";
import { calendarDateLabel, calendarElement } from "../lib/public-calendar-summary";
import type { PublicCalendarSummary } from "../lib/public-calendar-summary";
import { withPublicChannelId } from "../lib/channel-links";

function dateHref(date: string, channelId: string) {
  return withPublicChannelId(`/daily/${encodeURIComponent(date)}`, channelId);
}

export function PublicDateStrip({
  date,
  element,
  channelId = "organic",
  civilDate,
  initialSummary,
}: {
  date: string;
  element: string;
  channelId?: string;
  civilDate?: string;
  initialSummary?: PublicCalendarSummary | null;
}) {
  const week = civilDate && date >= civilDate ? calendarForwardWeek(civilDate) : calendarWeek(date);
  const summary = usePublicCalendar(week[0] ?? "", week.at(-1) ?? "", true, initialSummary);
  return (
    <div className="fh-date-scroll">
      <nav className="fh-date-strip" aria-label="日期浏览">
        {week.map((day) => (
          <a
            key={day}
            className={`fh-day${day === date ? " fh-day-active" : ""}`}
            href={dateHref(day, channelId)}
            aria-current={day === date ? "date" : undefined}
            aria-label={`查看${day}穿搭`}
          >
            <span className="fh-day-label">
              {summary?.days.find((item) => item.fortuneDate === day)?.dateLabel ??
                calendarDateLabel(day, civilDate)}
            </span>
            <span className="fh-day-number">{Number(day.slice(8))}</span>
            <span className="fh-day-status">
              {day === date
                ? element
                : calendarElement(summary?.days.find((item) => item.fortuneDate === day))}
            </span>
          </a>
        ))}
      </nav>
    </div>
  );
}

export function DateCalendar({
  date,
  element = "",
  onBack,
  browse = true,
  channelId = "organic",
}: {
  date: string;
  element?: string;
  onBack?: () => void;
  browse?: boolean;
  channelId?: string;
}) {
  const [month, setMonth] = useState(date.slice(0, 7));
  const cells = calendarMonth(month);
  const summary = usePublicCalendar(cells[0]?.date ?? "", cells.at(-1)?.date ?? "", browse);
  return (
    <section className="public-date-calendar" aria-label="穿衣日历">
      <div className="fh-calendar-heading">
        <span role="heading" aria-level={2}>
          穿衣日历
        </span>
        {onBack ? (
          <button type="button" className="fh-back-today" onClick={onBack}>
            返回所选日
          </button>
        ) : (
          <a className="fh-back-today" href={withPublicChannelId("/", channelId)}>
            查看当前内容
          </a>
        )}
      </div>
      <p className="fh-calendar-note">
        {browse ? "日历展示每日五行；后天起穿搭暂不开放。" : "预览仅展示当前编辑日期。"}
      </p>
      <div className="fh-calendar-card">
        <div className="fh-calendar-month">
          {browse ? (
            <button
              type="button"
              aria-label="上个月"
              onClick={() => setMonth(adjacentMonth(month, -1))}
            >
              ‹
            </button>
          ) : null}
          <span role="heading" aria-level={3}>
            {month.slice(0, 4)}年{Number(month.slice(5))}月
          </span>
          {browse ? (
            <button
              type="button"
              aria-label="下个月"
              onClick={() => setMonth(adjacentMonth(month, 1))}
            >
              ›
            </button>
          ) : null}
        </div>
        <div className="fh-weekdays">
          {["一", "二", "三", "四", "五", "六", "日"].map((label) => (
            <span key={label}>{label}</span>
          ))}
        </div>
        <div className="fh-calendar-grid">
          {cells.map((cell) => {
            const active = cell.date === date;
            const body = (
              <>
                <span className="fh-calendar-number">{cell.day}</span>
                <span className="fh-calendar-status">
                  {active
                    ? element
                    : browse
                      ? calendarElement(
                          summary?.days.find((item) => item.fortuneDate === cell.date),
                        )
                      : ""}
                </span>
              </>
            );
            return browse ? (
              <a
                key={cell.date}
                href={dateHref(cell.date, channelId)}
                aria-current={active ? "date" : undefined}
                className={`fh-calendar-day${cell.outside ? " fh-calendar-outside" : ""}${active ? " fh-calendar-selected" : ""}`}
                aria-label={`查看${cell.date}穿搭`}
              >
                {body}
              </a>
            ) : (
              <button
                key={cell.date}
                type="button"
                className={`fh-calendar-day${active ? " fh-calendar-selected" : ""}`}
                disabled={!active}
                aria-current={active ? "date" : undefined}
                onClick={onBack}
              >
                {body}
              </button>
            );
          })}
        </div>
      </div>
    </section>
  );
}
