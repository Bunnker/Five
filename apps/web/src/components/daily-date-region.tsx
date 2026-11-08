import type { DailyDateData } from "../lib/today";
import { formatPublicFortuneDate } from "./today-date-region";

export interface DailyDateRegionProps {
  daily: DailyDateData;
}

export function DailyDateRegion({ daily }: DailyDateRegionProps) {
  const { calendar, fortuneDate } = daily.content;
  const manualBasis = daily.content.colorBasis?.mode === "manual" ? daily.content.colorBasis : null;

  return (
    <section
      aria-labelledby="daily-element-heading"
      className="today-date-card"
      data-day-element={manualBasis?.element ?? calendar.dayElement}
      data-day-element-label={manualBasis?.elementLabel ?? calendar.dayElementLabel}
    >
      <div className="today-date-card__calendar">
        <time dateTime={fortuneDate}>{formatPublicFortuneDate(fortuneDate)}</time>
        <span aria-hidden="true">·</span>
        <span>{calendar.weekdayText}</span>
      </div>

      <h1
        id="daily-element-heading"
        aria-label={
          manualBasis
            ? `本日配色依据${manualBasis.elementLabel}，人工调整`
            : `当日${calendar.dayElementLabel}日`
        }
      >
        {manualBasis ? (
          <>
            配色<strong>{manualBasis.elementLabel}</strong>
          </>
        ) : (
          <>
            当日<strong>{calendar.dayElementLabel}</strong>日
          </>
        )}
      </h1>
      {manualBasis ? (
        <p className="today-date-card__boundary-note">
          人工调整配色 · 历法日五行为{calendar.dayElementLabel}
        </p>
      ) : null}

      <dl className="today-date-card__details" aria-label="当日历法信息">
        <div>
          <dt>农历</dt>
          <dd>{calendar.lunarDateText}</dd>
        </div>
        <div>
          <dt>日干支</dt>
          <dd>{calendar.ganzhiDay}日</dd>
        </div>
        <div>
          <dt>日五行</dt>
          <dd>{calendar.dayElementLabel}</dd>
        </div>
      </dl>
    </section>
  );
}
