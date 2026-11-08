import { Controller, Get, Inject, Param, Res, StreamableFile } from "@nestjs/common";

import { POSTER_ASSET_STORE, type PosterAssetStore } from "./poster-asset.store";
import { PosterJobService } from "./poster-job.service";

interface PosterAssetHttpReply {
  header(name: string, value: string): unknown;
  status(code: number): unknown;
}

const CONTROLLED_POSTER_ASSET_KEY = /^poster-[A-Za-z0-9_-]{1,180}\.(?:png|svg)$/u;

function controlledPosterMediaType(assetKey: string): string | null {
  if (!CONTROLLED_POSTER_ASSET_KEY.test(assetKey)) {
    return null;
  }
  return assetKey.endsWith(".svg") ? "image/svg+xml; charset=utf-8" : "image/png";
}

@Controller("api/v1/poster-assets")
export class PosterAssetController {
  constructor(
    @Inject(POSTER_ASSET_STORE)
    private readonly store: PosterAssetStore,
    private readonly jobs: PosterJobService,
  ) {}

  @Get(":assetKey")
  async get(
    @Param("assetKey") assetKey: string,
    @Res({ passthrough: true }) reply: PosterAssetHttpReply,
  ): Promise<StreamableFile | null> {
    const mediaType = controlledPosterMediaType(assetKey);
    if (mediaType === null) {
      reply.status(404);
      return null;
    }

    let body: Buffer | null;
    try {
      if (!(await this.jobs.assetIsCurrent(assetKey))) {
        reply.status(404);
        return null;
      }
      body = await this.store.read(assetKey);
      if (!(await this.jobs.assetIsCurrent(assetKey))) body = null;
    } catch {
      body = null;
    }
    if (body === null) {
      reply.status(404);
      return null;
    }

    reply.header("Cache-Control", "no-store");
    reply.header("Content-Disposition", `inline; filename="${assetKey}"`);
    reply.header("Content-Type", mediaType);
    reply.status(200);
    return new StreamableFile(body);
  }
}
