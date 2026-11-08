import { loadToday, type PublicDailyContentData } from "./today";
import { loadDaily } from "./daily";
import { withPublicChannelId } from "./channel-links";
import { parsePublicChannelId } from "./channel-links";

export type TodayEntrySearchParamValue = string | string[] | undefined;
export type TodayEntrySearchParams = Record<string, TodayEntrySearchParamValue>;

export interface ResolveTodayEntryOptions {
  contentVersion: string | null | undefined;
  requireChannelId?: boolean;
}

export type TodayEntryResolution =
  | {
      channelId: string | null;
      contentVersion: string;
      fortuneDate: string;
      status: "ready";
      today: PublicDailyContentData;
    }
  | {
      status: "invalid" | "stale" | "unavailable";
    };

const fortuneDatePattern = /^(\d{4})-(\d{2})-(\d{2})$/u;

function isBoundedValue(value: string, maxLength: number): boolean {
  return (
    value.length >= 1 &&
    value.length <= maxLength &&
    !Array.from(value).some((character) => {
      const code = character.codePointAt(0)!;
      return code <= 31 || code === 127;
    })
  );
}

function isFortuneDate(value: string): boolean {
  const match = fortuneDatePattern.exec(value);
  if (match === null) {
    return false;
  }

  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const parsed = new Date(0);
  parsed.setUTCHours(0, 0, 0, 0);
  parsed.setUTCFullYear(year, month - 1, day);

  return (
    parsed.getUTCFullYear() === year &&
    parsed.getUTCMonth() === month - 1 &&
    parsed.getUTCDate() === day
  );
}

function getSingleParam(
  value: TodayEntrySearchParamValue,
  isValid: (candidate: string) => boolean,
): string | null {
  return typeof value === "string" && isValid(value) ? value : null;
}

export function resolveTodayEntry(
  today: PublicDailyContentData | null,
  params: TodayEntrySearchParams,
  { contentVersion, requireChannelId = false }: ResolveTodayEntryOptions,
): TodayEntryResolution {
  const fortuneDate = getSingleParam(params.fortuneDate, isFortuneDate);
  const expectedContentVersion = getSingleParam(params.expectedContentVersion, (value) =>
    isBoundedValue(value, 128),
  );
  const carriesChannelId = params.channelId !== undefined;
  const channelId = carriesChannelId ? parsePublicChannelId(params.channelId) : "organic";

  if (
    (params.audience !== undefined &&
      !["all", "women", "men"].includes(params.audience as string)) ||
    fortuneDate === null ||
    expectedContentVersion === null ||
    ((requireChannelId || carriesChannelId) && channelId === null)
  ) {
    return { status: "invalid" };
  }

  if (
    today === null ||
    typeof contentVersion !== "string" ||
    !isBoundedValue(contentVersion, 128)
  ) {
    return { status: "unavailable" };
  }

  if (today.content.fortuneDate !== fortuneDate || contentVersion !== expectedContentVersion) {
    return { status: "stale" };
  }

  return {
    channelId,
    contentVersion,
    fortuneDate,
    status: "ready",
    today,
  };
}

/** Date-specific pages use the public daily reader; only a context-free help
 * entry resolves the server's current date. Never manufacture a today clock. */
export async function loadEntryContent(
  params: TodayEntrySearchParams,
  { requestId, allowCurrent = false }: { requestId: string | null; allowCurrent?: boolean },
): Promise<PublicDailyContentData | null> {
  if (
    params.fortuneDate === undefined &&
    params.expectedContentVersion === undefined &&
    allowCurrent
  ) {
    return loadToday({ requestId });
  }
  if (
    (params.audience !== undefined &&
      !["all", "women", "men"].includes(params.audience as string)) ||
    typeof params.fortuneDate !== "string" ||
    !isFortuneDate(params.fortuneDate) ||
    typeof params.expectedContentVersion !== "string" ||
    !isBoundedValue(params.expectedContentVersion, 128)
  )
    return null;
  return loadDaily({
    fortuneDate: params.fortuneDate,
    expectedContentVersion: params.expectedContentVersion,
    requestId,
    ...(params.audience === "women" || params.audience === "men" || params.audience === "all"
      ? { audience: params.audience }
      : {}),
  });
}

export function entryReturnHref(params: TodayEntrySearchParams): string {
  const path =
    typeof params.fortuneDate === "string" && isFortuneDate(params.fortuneDate)
      ? `/daily/${params.fortuneDate}`
      : "/";
  const selected =
    params.audience === "women" || params.audience === "men" || params.audience === "all"
      ? `${path}?audience=${params.audience}`
      : path;
  return withPublicChannelId(selected, params.channelId);
}
