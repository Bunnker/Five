import { createHash } from "node:crypto";

import type { components } from "@five/api-contract";

import { PublicContentContextResolver } from "../public-content/public-content-context-resolver";
import { RequestContextResolver } from "../request-context/request-context-resolver";
import type {
  DailyContentResolutionReader,
  ResolveDailyContentInput,
} from "./daily-content-resolution.reader";
import { isPublicOutfitDate } from "./public-outfit-visibility";
import { TodayCachePolicy } from "./today-cache-policy";

type DailyContent = components["schemas"]["DailyContent"];
type DailyContentResponse = components["schemas"]["DailyContentResponse"];
type UserAudience = components["schemas"]["UserAudience"];

export type ReadDailyContentInput = ResolveDailyContentInput & {
  audience?: UserAudience;
};

/**
 * Apply an explicit audience projection while keeping the shared date, calendar,
 * tier and version facts intact. The current legacy snapshot has one looks array;
 * future channel snapshots can provide the channel-specific looks before this
 * seam is expanded. Omitting audience preserves the old response exactly.
 */
export function projectDailyContentAudience(
  content: DailyContent,
  audience: UserAudience | undefined,
): DailyContent {
  if (audience === undefined || audience === "all") {
    return audience === undefined ? content : { ...content, audience };
  }
  const target = audience === "women" ? "adult_women" : "adult_men";
  const looks = content.looks.filter((look) =>
    ["adult_unisex", "adult_general", target].includes(look.audience.code),
  );
  const visibleLookIds = new Set(looks.map((look) => look.lookId));
  return {
    ...content,
    audience,
    looks,
    outfitFormulas: content.outfitFormulas.flatMap((formula) => {
      const lookIds = formula.lookIds.filter((lookId) => visibleLookIds.has(lookId));
      return lookIds.length === 0 ? [] : [{ ...formula, lookIds }];
    }),
  };
}

export interface ReadyDailyContent {
  body: DailyContentResponse;
  cacheControl: string;
  contentVersion: string;
  etag: string;
  kind: "ready";
}

export type DailyContentResult =
  | ReadyDailyContent
  | {
      kind: "expired";
    }
  | {
      kind: "not_open";
    }
  | {
      kind: "missing";
    };

const PUBLIC_RETENTION_DAYS = 90;
const MILLISECONDS_PER_DAY = 86_400_000;

function toUtcMidnight(fortuneDate: string): number {
  return Date.parse(`${fortuneDate}T00:00:00.000Z`);
}

export function isOutsidePublicRetention(
  requestedFortuneDate: string,
  currentFortuneDate: string,
): boolean {
  const ageMilliseconds = toUtcMidnight(currentFortuneDate) - toUtcMidnight(requestedFortuneDate);

  // Keeping the boundary day public satisfies the PRD's "at least 90 days" guarantee.
  return ageMilliseconds > PUBLIC_RETENTION_DAYS * MILLISECONDS_PER_DAY;
}

function createRepresentationEtag(body: DailyContentResponse): string {
  const digest = createHash("sha256").update(JSON.stringify(body), "utf8").digest("base64url");
  return `"sha256-${digest}"`;
}

function createResolution(
  content: DailyContent,
  expectedContentVersion: string | null,
  reason: DailyContentResponse["resolution"]["reason"],
): DailyContentResponse["resolution"] {
  const servedContentVersion = content.versions.contentVersion;
  const versionChanged =
    expectedContentVersion !== null && expectedContentVersion !== servedContentVersion;

  if ((versionChanged && reason === "current") || (!versionChanged && reason !== "current")) {
    throw new RangeError("Daily content resolution reason does not match the served version");
  }

  return {
    expectedContentVersion,
    reason,
    servedContentVersion,
    versionChanged,
  };
}

export class DailyContentService {
  constructor(
    private readonly requestContextResolver: RequestContextResolver,
    private readonly publicContentContextResolver: PublicContentContextResolver,
    private readonly dailyContentResolutionReader: DailyContentResolutionReader,
    private readonly cachePolicy: TodayCachePolicy,
  ) {}

  async read({
    expectedContentVersion,
    fortuneDate,
    audience,
  }: ReadDailyContentInput): Promise<DailyContentResult> {
    const requestContext = this.requestContextResolver.resolve();
    if (!isPublicOutfitDate(fortuneDate, requestContext)) {
      return { kind: "not_open" };
    }
    const publicContentContext = this.publicContentContextResolver.resolve(requestContext);
    if (isOutsidePublicRetention(fortuneDate, publicContentContext.servedFortuneDate)) {
      return { kind: "expired" };
    }

    // The resolver returns the active pointer, public payload, and lifecycle reason from one
    // safe snapshot; the old link never selects an immutable historical payload directly.
    const resolved = await this.dailyContentResolutionReader.resolve({
      expectedContentVersion,
      fortuneDate,
      audience,
    });
    if (resolved.kind === "missing" || resolved.content.fortuneDate !== fortuneDate) {
      return { kind: "missing" };
    }
    const content = projectDailyContentAudience(resolved.content, audience);

    const body: DailyContentResponse = {
      content,
      requestedFortuneDate: fortuneDate,
      resolution: createResolution(content, expectedContentVersion, resolved.reason),
    };
    const cache = this.cachePolicy.calculate(requestContext, content.effectiveTo);

    return {
      body,
      cacheControl: cache.cacheControl,
      contentVersion: content.versions.contentVersion,
      etag: createRepresentationEtag(body),
      kind: "ready",
    };
  }
}
