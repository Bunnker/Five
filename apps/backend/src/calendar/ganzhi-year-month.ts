import { Solar } from "lunar-javascript";

const DATE_PATTERN = /^(\d{4})-(\d{2})-(\d{2})$/;

/** 日期展示按立春、节令所在日期切换，不参与日干支或穿衣档位计算。 */
export function resolveGanzhiYearMonth(fortuneDate: string): {
  ganzhiYear: string;
  ganzhiMonth: string;
} {
  const match = DATE_PATTERN.exec(fortuneDate);
  if (match === null || match[0] !== fortuneDate) {
    throw new RangeError(`fortuneDate must use YYYY-MM-DD: ${fortuneDate}`);
  }

  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const date = new Date(0);
  date.setUTCFullYear(year, month - 1, day);

  // Solar 可接受部分越界日期；先拒绝进位，避免把别的日期展示到当前内容上。
  if (
    year < 1 ||
    date.getUTCFullYear() !== year ||
    date.getUTCMonth() !== month - 1 ||
    date.getUTCDate() !== day
  ) {
    throw new RangeError(`fortuneDate is not a valid Gregorian date: ${fortuneDate}`);
  }

  const lunar = Solar.fromYmd(year, month, day).getLunar();
  return {
    ganzhiYear: lunar.getYearInGanZhiByLiChun(),
    ganzhiMonth: lunar.getMonthInGanZhi(),
  };
}
