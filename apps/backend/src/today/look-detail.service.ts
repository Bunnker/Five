import type { components } from "@five/api-contract";

import { RequestContextResolver } from "../request-context/request-context-resolver";
import { projectDailyContentAudience } from "./daily-content.service";
import { isPublicOutfitDate } from "./public-outfit-visibility";
import type { PublishedContentReader } from "./today-content.service";

type LookDetailResponse = components["schemas"]["LookDetailResponse"];
type UserAudience = components["schemas"]["UserAudience"];

export interface ReadLookDetailInput {
  expectedContentVersion: string;
  fortuneDate: string;
  lookId: string;
  audience?: UserAudience;
}

export type LookDetailResult =
  | {
      body: LookDetailResponse;
      contentVersion: string;
      kind: "ready";
    }
  | {
      currentContentVersion: string;
      expectedContentVersion: string;
      kind: "version_changed";
    }
  | {
      kind: "missing";
    };

export class LookDetailService {
  constructor(
    private readonly publishedContentReader: PublishedContentReader,
    private readonly requestContextResolver: RequestContextResolver,
  ) {}

  async read({
    expectedContentVersion,
    fortuneDate,
    lookId,
    audience,
  }: ReadLookDetailInput): Promise<LookDetailResult> {
    if (!isPublicOutfitDate(fortuneDate, this.requestContextResolver.resolve())) {
      return { kind: "missing" };
    }
    // One reader call keeps the active pointer, immutable payload, and look on one snapshot.
    const sourceContent =
      audience === undefined
        ? await this.publishedContentReader.findActiveByFortuneDate(fortuneDate)
        : await this.publishedContentReader.findActiveByFortuneDate(fortuneDate, audience);
    if (sourceContent === null || sourceContent.fortuneDate !== fortuneDate) {
      return { kind: "missing" };
    }
    const content = projectDailyContentAudience(sourceContent, audience);

    const contentVersion = content.versions.contentVersion;
    if (contentVersion !== expectedContentVersion) {
      return {
        currentContentVersion: contentVersion,
        expectedContentVersion,
        kind: "version_changed",
      };
    }

    const look = content.looks.find((candidate) => candidate.lookId === lookId);
    if (look === undefined) {
      return { kind: "missing" };
    }

    return {
      body: {
        contentVersion,
        fortuneDate: content.fortuneDate,
        look,
      },
      contentVersion,
      kind: "ready",
    };
  }
}
