import type { PosterAssetStore } from "../poster/poster-asset.store";
import type { DailyContentReader } from "../today/daily-content.controller";
import type { components } from "@five/api-contract";
import { shareCoverKey, type ShareCoverFormat } from "./share-cover-renderer";

import {
  miniPosterKey,
  posterScene,
  posterSceneDate,
  posterSceneAudience,
  type ShareAudience,
} from "./mini-program-code";
import { projectDailyContentAudience } from "../today/daily-content.service";

type DailyContent = components["schemas"]["DailyContent"];
export const SHARE_COVER_STORE = Symbol("SHARE_COVER_STORE");

export class ShareCoverService {
  constructor(
    private readonly reader: DailyContentReader,
    private readonly store: PosterAssetStore,
    readonly codeScope?: string,
  ) {}

  async content(
    date: string,
    version: string,
    audience?: ShareAudience,
  ): Promise<DailyContent | null> {
    const result = await this.reader.read({
      fortuneDate: date,
      expectedContentVersion: version,
      ...(audience === undefined ? {} : { audience }),
    });
    if (!(
      result.kind === "ready" &&
      result.body.content.fortuneDate === date &&
      result.contentVersion === version
    ))
      return null;
    const content = projectDailyContentAudience(result.body.content, audience);
    return audience !== undefined && content.looks.length === 0 ? null : content;
  }

  async read(
    date: string,
    version: string,
    format: ShareCoverFormat,
    audience?: ShareAudience,
  ): Promise<Buffer | null> {
    if (!(await this.content(date, version, audience))) return null;
    const bytes = await this.store.read(shareCoverKey(date, version, format, audience));
    // A version can be withdrawn while the object download is in flight.
    if (!bytes || !(await this.content(date, version, audience))) return null;
    return bytes;
  }
  async poster(date: string, version: string, audience?: ShareAudience): Promise<Buffer | null> {
    if (!this.codeScope || !(await this.content(date, version, audience))) return null;
    const bytes = await this.store.read(miniPosterKey(date, version, this.codeScope, audience));
    return bytes && (await this.content(date, version, audience)) ? bytes : null;
  }
  async landing(
    scene: string,
  ): Promise<components["schemas"]["MiniProgramPosterLandingResponse"] | null> {
    const date = posterSceneDate(scene);
    if (!date) return null;
    const audience = posterSceneAudience(scene);
    const result = await this.reader.read({
      fortuneDate: date,
      expectedContentVersion: null,
      ...(audience === undefined ? {} : { audience }),
    });
    if (result.kind !== "ready" || result.body.content.fortuneDate !== date) return null;
    const content = projectDailyContentAudience(result.body.content, audience);
    if (audience !== undefined && content.looks.length === 0) return null;
    return {
      fortuneDate: date,
      ...(audience === undefined ? {} : { audience }),
      sourceVersionMatches: posterScene(date, result.contentVersion, audience) === scene,
      content,
    };
  }
}
