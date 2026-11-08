import { ShareCoverModule } from "./share-cover/share-cover.module";
import { FavoritesModule } from "./favorites/favorites.module";
import { UserOperationsModule } from "./user-operations/user-operations.module";
import { Module } from "@nestjs/common";

import { AdminHttpModule } from "./admin-http/admin-http.module";
import { DatabaseModule } from "./database/database.module";
import { FeedbackModule } from "./feedback/feedback.module";
import { HealthModule } from "./health/health.module";
import { PosterModule } from "./poster/poster.module";
import { PersonalFortuneModule } from "./personal-fortune/personal-fortune.module";
import { ProductAnalyticsModule } from "./product-analytics/product-analytics.module";
import { RequestContextModule } from "./request-context/request-context.module";
import { TodayModule } from "./today/today.module";
import { WechatAuthModule } from "./wechat-auth/wechat-auth.module";

@Module({
  imports: [
    UserOperationsModule,
    FavoritesModule,
    AdminHttpModule,
    DatabaseModule,
    FeedbackModule,
    HealthModule,
    PosterModule,
    PersonalFortuneModule,
    ShareCoverModule,
    ProductAnalyticsModule,
    RequestContextModule,
    TodayModule,
    WechatAuthModule,
  ],
})
export class AppModule {}
