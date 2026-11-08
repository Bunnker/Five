import { Module } from "@nestjs/common";
import type { Pool } from "pg";
import { DatabaseModule } from "../database/database.module";
import { DATABASE_POOL } from "../database/postgres-pool";
import { WechatAuthModule } from "../wechat-auth/wechat-auth.module";
import { FavoritesModule } from "../favorites/favorites.module";
import { TodayModule } from "../today/today.module";
import { DAILY_CONTENT_READER, type DailyContentReader } from "../today/daily-content.controller";
import { RequestContextModule } from "../request-context/request-context.module";
import { RequestContextResolver } from "../request-context/request-context-resolver";
import { UserOperationsStore } from "./user-operations.store";
import { USER_OPERATIONS, UserOperationsService } from "./user-operations.service";
import { UserAccountController } from "./user-account.controller";
import { USER_POINTS, UserPointsService } from "./user-points.service";
import { AdminUsersController } from "./admin-users.controller";
@Module({
  imports: [DatabaseModule, WechatAuthModule, TodayModule, FavoritesModule, RequestContextModule],
  controllers: [UserAccountController, AdminUsersController],
  providers: [
    {
      provide: USER_OPERATIONS,
      inject: [DATABASE_POOL, DAILY_CONTENT_READER, RequestContextResolver],
      useFactory: (pool: Pool, content: DailyContentReader, context: RequestContextResolver) =>
        new UserOperationsService(new UserOperationsStore(pool), content, context),
    },
    {
      provide: USER_POINTS,
      inject: [DATABASE_POOL, RequestContextResolver],
      useFactory: (pool: Pool, context: RequestContextResolver) =>
        new UserPointsService(pool, context),
    },
  ],
})
export class UserOperationsModule {}
