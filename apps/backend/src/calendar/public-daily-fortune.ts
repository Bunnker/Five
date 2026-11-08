import { createHash } from "node:crypto";

import { CalendarRuleEngine } from "./calendar-rule-engine";

export const PUBLIC_DAILY_ALGORITHM_VERSION = "public-daily-fortune-v1" as const;
export const PUBLIC_LUCKY_NUMBERS_ALGORITHM_VERSION = "date-seed-sha256-v1-compatible" as const;
export const PUBLIC_LUCKY_ZODIAC_ALGORITHM_VERSION = "daily-zodiac-relations-v1" as const;

const NUMBER_POOL = 49;
const NUMBER_COUNT = 3;
const BRANCHES = ["子", "丑", "寅", "卯", "辰", "巳", "午", "未", "申", "酉", "戌", "亥"] as const;
const ZODIACS = ["鼠", "牛", "虎", "兔", "龙", "蛇", "马", "羊", "猴", "鸡", "狗", "猪"] as const;
type Branch = (typeof BRANCHES)[number];
type Zodiac = (typeof ZODIACS)[number];

const LIUHE: Readonly<Record<Branch, Branch>> = {
  子: "丑",
  丑: "子",
  寅: "亥",
  亥: "寅",
  卯: "戌",
  戌: "卯",
  辰: "酉",
  酉: "辰",
  巳: "申",
  申: "巳",
  午: "未",
  未: "午",
};
const SANHE: Readonly<Record<Branch, readonly [Branch, Branch]>> = {
  申: ["子", "辰"],
  子: ["申", "辰"],
  辰: ["申", "子"],
  亥: ["卯", "未"],
  卯: ["亥", "未"],
  未: ["亥", "卯"],
  寅: ["午", "戌"],
  午: ["寅", "戌"],
  戌: ["寅", "午"],
  巳: ["酉", "丑"],
  酉: ["巳", "丑"],
  丑: ["巳", "酉"],
};
const CHONG: Readonly<Record<Branch, Branch>> = {
  子: "午",
  午: "子",
  丑: "未",
  未: "丑",
  寅: "申",
  申: "寅",
  卯: "酉",
  酉: "卯",
  辰: "戌",
  戌: "辰",
  巳: "亥",
  亥: "巳",
};

const FORTUNE_BY_ELEMENT = {
  wood: {
    title: "生发有序",
    summary: "适合先启动一件重要的事，再逐步完善。",
    action: "把计划拆成今天能完成的一步。",
  },
  fire: {
    title: "明朗推进",
    summary: "适合主动表达，把需要推进的事说清楚。",
    action: "先完成最需要沟通的一项任务。",
  },
  earth: {
    title: "稳中有进",
    summary: "先稳住节奏，再把一件重要的事推进到底。",
    action: "减少分心，给手头事项留出完整时间。",
  },
  metal: {
    title: "收敛聚焦",
    summary: "适合整理、取舍和收口，少做无效消耗。",
    action: "先处理一项需要落地的收尾工作。",
  },
  water: {
    title: "灵活蓄势",
    summary: "先观察再行动，给重要决定留一点余地。",
    action: "保留调整空间，按信息变化及时修正。",
  },
} as const;

type Element = keyof typeof FORTUNE_BY_ELEMENT;
type Fortune = (typeof FORTUNE_BY_ELEMENT)[Element] & {
  algorithmVersion: typeof PUBLIC_DAILY_ALGORITHM_VERSION;
  disclaimer: string;
};
type LuckyNumbers = {
  algorithmVersion: typeof PUBLIC_LUCKY_NUMBERS_ALGORITHM_VERSION;
  count: 3;
  pool: 49;
  values: readonly [number, number, number];
};
type LuckyZodiac = {
  algorithmVersion: typeof PUBLIC_LUCKY_ZODIAC_ALGORITHM_VERSION;
  items: readonly [
    { name: Zodiac; iconKey: string; relation: "六合" },
    { name: Zodiac; iconKey: string; relation: "三合" },
    { name: Zodiac; iconKey: string; relation: "三合" },
  ];
};

export interface PublicDailyResult {
  date: string;
  fortune: Fortune;
  numbers: LuckyNumbers;
  zodiacs: LuckyZodiac;
}

function validateDate(date: string): void {
  if (!/^\d{4}-\d{2}-\d{2}$/u.test(date)) {
    throw new Error("date must use YYYY-MM-DD");
  }
  const parsed = new Date(`${date}T00:00:00.000Z`);
  if (!Number.isFinite(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== date) {
    throw new Error("date must be a valid Gregorian date");
  }
}

function zodiac(branch: Branch): Zodiac {
  return ZODIACS[BRANCHES.indexOf(branch)]!;
}

function sha256(input: string | Uint8Array): Buffer {
  return createHash("sha256").update(input).digest();
}

function digitalRoot(value: number): number {
  return value === 0 ? 0 : 1 + ((value - 1) % 9);
}

function publicNumbers(date: string): LuckyNumbers {
  const [year, month, day] = date.split("-").map(Number);
  const dayNumber = digitalRoot(year! + month! + day!);
  let state = sha256(`${date}||${dayNumber}|0`);
  const values = new Set<number>();
  while (values.size < NUMBER_COUNT) {
    state = sha256(state);
    for (let offset = 0; offset < state.length && values.size < NUMBER_COUNT; offset += 2) {
      values.add((state.readUInt16BE(offset) % NUMBER_POOL) + 1);
    }
  }
  const sorted = [...values].sort((left, right) => left - right) as [number, number, number];
  return {
    algorithmVersion: PUBLIC_LUCKY_NUMBERS_ALGORITHM_VERSION,
    count: NUMBER_COUNT,
    pool: NUMBER_POOL,
    values: sorted,
  };
}

function publicZodiacs(dayBranch: Branch): LuckyZodiac {
  const candidates = [
    { branch: LIUHE[dayBranch], relation: "六合" as const },
    ...SANHE[dayBranch].map((branch) => ({ branch, relation: "三合" as const })),
  ];
  const clash = CHONG[dayBranch];
  if (candidates.some((candidate) => candidate.branch === clash)) {
    throw new Error("public zodiac candidates cannot include the day clash branch");
  }
  const [first, second, third] = candidates;
  if (first === undefined || second === undefined || third === undefined) {
    throw new Error("public zodiac candidates must contain three entries");
  }
  const items: LuckyZodiac["items"] = [
    {
      iconKey: `zodiac-${zodiac(first.branch)}`,
      name: zodiac(first.branch),
      relation: "六合",
    },
    {
      iconKey: `zodiac-${zodiac(second.branch)}`,
      name: zodiac(second.branch),
      relation: "三合",
    },
    {
      iconKey: `zodiac-${zodiac(third.branch)}`,
      name: zodiac(third.branch),
      relation: "三合",
    },
  ];
  return { algorithmVersion: PUBLIC_LUCKY_ZODIAC_ALGORITHM_VERSION, items };
}

export function calculatePublicDailyResult(date: string): PublicDailyResult {
  validateDate(date);
  const calendar = new CalendarRuleEngine().evaluate(date);
  const element = calendar.dayElement as Element;
  const fortune = {
    ...FORTUNE_BY_ELEMENT[element],
    algorithmVersion: PUBLIC_DAILY_ALGORITHM_VERSION,
    disclaimer: "公共日期内容，仅供传统文化参考。",
  } as Fortune;
  return {
    date,
    fortune,
    numbers: publicNumbers(date),
    zodiacs: publicZodiacs(calendar.dayBranch),
  };
}
