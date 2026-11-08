import { miniCodeProviderFromEnvironment } from "./mini-program-code";
import { MiniProgramPosterController } from "./mini-program-poster.controller";
import { Module } from "@nestjs/common";
import type { Pool } from "pg";
import { DatabaseModule } from "../database/database.module";
import { DATABASE_POOL } from "../database/postgres-pool";
import { TodayModule } from "../today/today.module";
import { DAILY_CONTENT_READER, type DailyContentReader } from "../today/daily-content.controller";
import { shareCoverStoreFromEnvironment } from "../storage/asset-storage.configuration";
import type { PosterAssetStore } from "../poster/poster-asset.store";
import { ShareCoverController } from "./share-cover.controller";
import { ShareCoverService, SHARE_COVER_STORE } from "./share-cover.service";
import { ShareCoverWorker } from "./share-cover.worker";
import { ShareCoverRenderer } from "./share-cover-renderer";

@Module({
  imports: [DatabaseModule, TodayModule],
  controllers: [ShareCoverController, MiniProgramPosterController],
  exports: [ShareCoverWorker],
  providers: [
    { provide: SHARE_COVER_STORE, useFactory: () => shareCoverStoreFromEnvironment() },
    {
      provide: ShareCoverService,
      inject: [DAILY_CONTENT_READER, SHARE_COVER_STORE],
      useFactory: (reader: DailyContentReader, store: PosterAssetStore) =>
        new ShareCoverService(reader, store, miniCodeProviderFromEnvironment()?.scope),
    },
    {
      provide: ShareCoverWorker,
      inject: [DATABASE_POOL, ShareCoverService, SHARE_COVER_STORE],
      useFactory: (pool: Pool, service: ShareCoverService, store: PosterAssetStore) =>
        new ShareCoverWorker(
          async () => {
            const result = await pool.query<{
              date: string;
              version: string;
            }>(`SELECT day.fortune_date::text AS date, day.active_content_version AS version
          FROM content_lifecycle_days day JOIN content_versions version ON version.content_version = day.active_content_version
          WHERE version.state = 'published' ORDER BY day.fortune_date DESC`);
            return result.rows.flatMap((candidate) => [
              candidate,
              { ...candidate, audience: "women" as const },
              { ...candidate, audience: "men" as const },
            ]);
          },
          service,
          store,
          new ShareCoverRenderer(),
          miniCodeProviderFromEnvironment(),
        ),
    },
  ],
})
export class ShareCoverModule {}
