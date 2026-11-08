import { Module } from "@nestjs/common";
import type { Pool } from "pg";
import { DatabaseModule } from "../database/database.module";
import { DATABASE_POOL } from "../database/postgres-pool";
import { WechatAuthModule } from "../wechat-auth/wechat-auth.module";
import { TodayModule } from "../today/today.module";
import { DAILY_CONTENT_READER, type DailyContentReader } from "../today/daily-content.controller";
import { SystemClock } from "../request-context/system-clock";
import { FavoritesController } from "./favorites.controller";
import { FAVORITES_SERVICE, FavoritesService } from "./favorites.service";
import { PostgresFavoritesStore } from "./favorites.store";
@Module({
  imports: [DatabaseModule, WechatAuthModule, TodayModule],
  controllers: [FavoritesController],
  exports: [FAVORITES_SERVICE],
  providers: [
    SystemClock,
    {
      provide: FAVORITES_SERVICE,
      inject: [DATABASE_POOL, DAILY_CONTENT_READER, SystemClock],
      useFactory: (pool: Pool, content: DailyContentReader, clock: SystemClock) =>
        new FavoritesService(new PostgresFavoritesStore(pool), content, clock),
    },
  ],
})
export class FavoritesModule {}
