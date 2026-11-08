import { shiftFortuneDate } from "../public-content/public-content-date";
import type { RequestContext } from "../request-context/request-context-resolver";
import { parseZonedDateTime } from "../request-context/zoned-date-time";

type OutfitVisibilityContext = Pick<RequestContext, "civilDate" | "responseGeneratedAt">;

/** 当前民用日之后，公开穿搭允许提前查看的完整天数（含边界日）。 */
export const PUBLIC_FUTURE_OUTFIT_DAYS = 30;

/** 基础五行不受此门槛影响；当前日之后的未来30日按安全公开版本直接开放。 */
export function isPublicOutfitDate(
  fortuneDate: string,
  { civilDate, responseGeneratedAt }: OutfitVisibilityContext,
): boolean {
  if (fortuneDate <= civilDate) return true;
  if (fortuneDate > shiftFortuneDate(civilDate, PUBLIC_FUTURE_OUTFIT_DAYS)) return false;

  // Keep the context field in the contract and consume it here so callers cannot
  // accidentally replace the server-side request context with device time.
  return parseZonedDateTime(responseGeneratedAt) !== null;
}
