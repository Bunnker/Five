import type { components } from "./generated";
import { isPublicDailyAlmanac, isPublicDailySummary } from "@five/api-contract/public-daily";

type Field = components["schemas"]["PublicDailyEditableField"];
type TextField = components["schemas"]["PublicDailyTextField"];
type Override = components["schemas"]["PublicDailyFieldOverride"];
type Editorial = components["schemas"]["PublicDailyEditorial"];

export const PUBLIC_DAILY_ZODIACS = [
  { key: "rat", name: "鼠" },
  { key: "ox", name: "牛" },
  { key: "tiger", name: "虎" },
  { key: "rabbit", name: "兔" },
  { key: "dragon", name: "龙" },
  { key: "snake", name: "蛇" },
  { key: "horse", name: "马" },
  { key: "goat", name: "羊" },
  { key: "monkey", name: "猴" },
  { key: "rooster", name: "鸡" },
  { key: "dog", name: "狗" },
  { key: "pig", name: "猪" },
] as const satisfies readonly {
  key: components["schemas"]["PublicDailyZodiacKey"];
  name: components["schemas"]["PublicDailyZodiacName"];
}[];
const READING_FIELDS = ["headline", "summary", "action", "reminder"] as const;
export const PUBLIC_DAILY_TEXT_FIELDS: readonly TextField[] = [
  "fortune.title",
  "fortune.summary",
  "fortune.action",
  ...PUBLIC_DAILY_ZODIACS.flatMap(({ key }) =>
    READING_FIELDS.map((field) => `zodiacReadings.${key}.${field}` as const),
  ),
];
export const PUBLIC_DAILY_EDITABLE_FIELDS: readonly Field[] = [
  ...PUBLIC_DAILY_TEXT_FIELDS,
  "numbers.values",
  "zodiacs.items",
  "almanac.xiDirection",
  "almanac.caiDirection",
  "almanac.yi",
  "almanac.ji",
];

export function publicDailyTextLimit(field: TextField): number {
  return field === "fortune.title" || field.endsWith(".headline")
    ? 32
    : field.startsWith("fortune.")
      ? 160
      : field.endsWith(".summary")
        ? 240
        : 120;
}
function record(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
function exact(value: Record<string, unknown>, keys: readonly string[]): boolean {
  return (
    Object.keys(value).length === keys.length && keys.every((key) => Object.hasOwn(value, key))
  );
}
function text(value: unknown, max: number): value is string {
  return typeof value === "string" && /\S/u.test(value) && [...value].length <= max;
}
export function isPublicDailyEditableField(value: unknown): value is Field {
  return (
    typeof value === "string" && (PUBLIC_DAILY_EDITABLE_FIELDS as readonly string[]).includes(value)
  );
}
export function isPublicDailyTextField(value: unknown): value is TextField {
  return (
    typeof value === "string" && (PUBLIC_DAILY_TEXT_FIELDS as readonly string[]).includes(value)
  );
}
export function isPublicDailyFieldValue(field: Field, value: unknown): boolean {
  if (isPublicDailyTextField(field)) return text(value, publicDailyTextLimit(field));
  if (field === "numbers.values")
    return (
      Array.isArray(value) &&
      value.length === 3 &&
      new Set(value).size === 3 &&
      value.every((v) => typeof v === "number" && Number.isInteger(v) && v >= 1 && v <= 49)
    );
  if (field === "zodiacs.items")
    return (
      Array.isArray(value) &&
      value.length === 3 &&
      new Set(value).size === 3 &&
      value.every((v) => PUBLIC_DAILY_ZODIACS.some((z) => z.name === v))
    );
  const almanac = {
    algorithmVersion: "daily-almanac-lunar177-sect1-v1",
    xiDirection: "正北",
    caiDirection: "正北",
    yi: ["无"],
    ji: ["无"],
  };
  return isPublicDailyAlmanac({ ...almanac, [field.slice("almanac.".length)]: value });
}
export function isPublicDailyFieldOverride(value: unknown): value is Override {
  if (
    !record(value) ||
    !exact(value, [
      "field",
      "value",
      "reason",
      "actorId",
      "changedAt",
      ...("origin" in value ? ["origin"] : []),
    ]) ||
    !isPublicDailyEditableField(value.field) ||
    !isPublicDailyFieldValue(value.field, value.value)
  )
    return false;
  if (value.origin === "legacy_snapshot")
    return value.actorId === null && value.changedAt === null && value.reason === null;
  return (
    (value.origin === undefined || value.origin === "operator") &&
    (isPublicDailyTextField(value.field) ? value.reason === null : text(value.reason, 500)) &&
    text(value.actorId, 128) &&
    value.actorId.trim() === value.actorId &&
    ![...value.actorId].some((c) => (c.codePointAt(0) ?? 0) <= 31 || c.codePointAt(0) === 127) &&
    typeof value.changedAt === "string" &&
    /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,9})?(?:Z|[+-]\d{2}:\d{2})$/u.test(
      value.changedAt,
    ) &&
    Number.isFinite(Date.parse(value.changedAt))
  );
}
/** Lightweight shape/value validation for admin consumers; the HTTP boundary
 * additionally checks the generated schema and date ownership. */
export function isPublicDailyEditorial(value: unknown): value is Editorial {
  return (
    record(value) &&
    exact(value, ["fortuneDate", "automatic", "overrides"]) &&
    typeof value.fortuneDate === "string" &&
    /^\d{4}-\d{2}-\d{2}$/u.test(value.fortuneDate) &&
    Number.isFinite(Date.parse(`${value.fortuneDate}T00:00:00Z`)) &&
    new Date(`${value.fortuneDate}T00:00:00Z`).toISOString().slice(0, 10) === value.fortuneDate &&
    isPublicDailySummary(value.automatic) &&
    value.automatic.almanac !== undefined &&
    value.automatic.zodiacReadings !== undefined &&
    Array.isArray(value.overrides) &&
    value.overrides.length <= PUBLIC_DAILY_EDITABLE_FIELDS.length &&
    value.overrides.every(isPublicDailyFieldOverride) &&
    new Set(value.overrides.map((v) => v.field)).size === value.overrides.length
  );
}
