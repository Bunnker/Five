import type { components } from "./generated";

type PublicDailySummary = components["schemas"]["PublicDailySummary"];
type ZodiacEntry = components["schemas"]["PublicLuckyZodiacEntry"];
type ZodiacReading = components["schemas"]["PublicZodiacReadingEntry"];
type Almanac = components["schemas"]["PublicDailyAlmanac"];

const ALMANAC_DIRECTIONS: readonly string[] = [
  "正北",
  "东北",
  "正东",
  "东南",
  "正南",
  "西南",
  "正西",
  "西北",
];

const ZODIAC_ICONS = {
  鼠: "zodiac-鼠",
  牛: "zodiac-牛",
  虎: "zodiac-虎",
  兔: "zodiac-兔",
  龙: "zodiac-龙",
  蛇: "zodiac-蛇",
  马: "zodiac-马",
  羊: "zodiac-羊",
  猴: "zodiac-猴",
  鸡: "zodiac-鸡",
  狗: "zodiac-狗",
  猪: "zodiac-猪",
} as const satisfies Record<ZodiacEntry["name"], string>;

function record(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function exactKeys(value: Record<string, unknown>, keys: readonly string[]): boolean {
  return (
    Object.keys(value).length === keys.length &&
    keys.every((key) => Object.prototype.hasOwnProperty.call(value, key))
  );
}

function text(value: unknown, max: number): value is string {
  return typeof value === "string" && /\S/u.test(value) && [...value].length <= max;
}

function zodiacIdentity(value: Record<string, unknown>): boolean {
  return (
    typeof value.name === "string" &&
    Object.prototype.hasOwnProperty.call(ZODIAC_ICONS, value.name) &&
    value.iconKey === ZODIAC_ICONS[value.name as ZodiacEntry["name"]]
  );
}

function isZodiacEntry(value: unknown): value is ZodiacEntry {
  return record(value) && exactKeys(value, ["name", "iconKey"]) && zodiacIdentity(value);
}

function isZodiacReading(value: unknown): value is ZodiacReading {
  return (
    record(value) &&
    exactKeys(value, ["name", "iconKey", "headline", "summary", "action", "reminder"]) &&
    zodiacIdentity(value) &&
    text(value.headline, 32) &&
    text(value.summary, 240) &&
    text(value.action, 120) &&
    text(value.reminder, 120)
  );
}

export function isPublicZodiacReadings(
  value: unknown,
): value is components["schemas"]["PublicZodiacReadings"] {
  return (
    record(value) &&
    exactKeys(value, ["algorithmVersion", "items"]) &&
    (value.algorithmVersion === "daily-zodiac-reading-v1" ||
      value.algorithmVersion === "daily-zodiac-reading-v2") &&
    Array.isArray(value.items) &&
    value.items.length === 12 &&
    value.items.every(isZodiacReading) &&
    new Set(value.items.map((item) => item.name)).size === 12
  );
}

function almanacActivities(value: unknown): value is string[] {
  return (
    Array.isArray(value) &&
    value.length >= 1 &&
    value.length <= 40 &&
    value.every((item: unknown) => text(item, 16)) &&
    new Set(value).size === value.length &&
    (!value.includes("无") || value.length === 1)
  );
}

export function isPublicDailyAlmanac(value: unknown): value is Almanac {
  return (
    record(value) &&
    exactKeys(value, ["algorithmVersion", "xiDirection", "caiDirection", "yi", "ji"]) &&
    value.algorithmVersion === "daily-almanac-lunar177-sect1-v1" &&
    typeof value.xiDirection === "string" &&
    ALMANAC_DIRECTIONS.includes(value.xiDirection) &&
    typeof value.caiDirection === "string" &&
    ALMANAC_DIRECTIONS.includes(value.caiDirection) &&
    almanacActivities(value.yi) &&
    almanacActivities(value.ji)
  );
}

/** The draft validator also runs in consumers that cannot bundle AJV. Keep this
 * guard lightweight and check its behavior against the generated JSON schema. */
export function isPublicDailySummary(value: unknown): value is PublicDailySummary {
  if (
    !record(value) ||
    !exactKeys(value, [
      "fortune",
      "numbers",
      "zodiacs",
      ...("zodiacReadings" in value ? ["zodiacReadings"] : []),
      ...("almanac" in value ? ["almanac"] : []),
    ]) ||
    !record(value.fortune) ||
    !record(value.numbers) ||
    !record(value.zodiacs)
  )
    return false;
  const { fortune, numbers, zodiacs } = value;
  const compatibleVersions =
    fortune.algorithmVersion === "public-daily-fortune-v2"
      ? record(value.zodiacReadings) &&
        value.zodiacReadings.algorithmVersion === "daily-zodiac-reading-v2" &&
        "almanac" in value
      : fortune.algorithmVersion === "public-daily-fortune-v1" &&
        !(
          record(value.zodiacReadings) &&
          value.zodiacReadings.algorithmVersion === "daily-zodiac-reading-v2"
        );
  return (
    exactKeys(fortune, ["algorithmVersion", "title", "summary", "action", "disclaimer"]) &&
    compatibleVersions &&
    text(fortune.title, 32) &&
    text(fortune.summary, 160) &&
    text(fortune.action, 160) &&
    text(fortune.disclaimer, 160) &&
    exactKeys(numbers, ["algorithmVersion", "count", "pool", "values"]) &&
    numbers.algorithmVersion === "date-seed-sha256-v1-compatible" &&
    numbers.count === 3 &&
    numbers.pool === 49 &&
    Array.isArray(numbers.values) &&
    numbers.values.length === 3 &&
    new Set(numbers.values).size === 3 &&
    numbers.values.every(
      (number: unknown) =>
        typeof number === "number" && Number.isInteger(number) && number >= 1 && number <= 49,
    ) &&
    exactKeys(zodiacs, ["algorithmVersion", "items"]) &&
    zodiacs.algorithmVersion === "daily-zodiac-relations-v1" &&
    Array.isArray(zodiacs.items) &&
    zodiacs.items.length === 3 &&
    zodiacs.items.every(isZodiacEntry) &&
    new Set(zodiacs.items.map((item) => item.name)).size === 3 &&
    (!("zodiacReadings" in value) || isPublicZodiacReadings(value.zodiacReadings)) &&
    (!("almanac" in value) || isPublicDailyAlmanac(value.almanac))
  );
}
