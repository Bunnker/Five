import { Module } from "@nestjs/common";
import { HttpAdapterHost } from "@nestjs/core";
import type { Pool } from "pg";

import { DatabaseModule } from "../database/database.module";
import { DATABASE_POOL } from "../database/postgres-pool";
import { SystemClock } from "../request-context/system-clock";
import { WechatAuthController } from "./wechat-auth.controller";
import { installWechatAuthProtection } from "./wechat-auth.protection";
import { WechatAuthService } from "./wechat-auth.service";
import { WECHAT_AUTH_STORE, type WechatAuthStore } from "./wechat-auth.store";
import {
  WECHAT_CODE_EXCHANGE,
  WechatHttpCodeExchange,
  type WechatCodeExchange,
} from "./wechat-code.exchange";
import { PostgresWechatAuthStore } from "./postgres-wechat-auth.store";

@Module({
  imports: [DatabaseModule],
  controllers: [WechatAuthController],
  providers: [
    SystemClock,
    {
      provide: WECHAT_AUTH_STORE,
      inject: [DATABASE_POOL],
      useFactory: (pool: Pool) => new PostgresWechatAuthStore(pool),
    },
    { provide: WECHAT_CODE_EXCHANGE, useFactory: () => new WechatHttpCodeExchange(process.env) },
    {
      provide: WechatAuthService,
      inject: [WECHAT_CODE_EXCHANGE, WECHAT_AUTH_STORE, SystemClock],
      useFactory: (exchange: WechatCodeExchange, store: WechatAuthStore, clock: SystemClock) =>
        new WechatAuthService(exchange, store, clock),
    },
  ],
  exports: [WechatAuthService],
})
export class WechatAuthModule {
  constructor(adapterHost: HttpAdapterHost, clock: SystemClock) {
    if (adapterHost.httpAdapter !== undefined) {
      installWechatAuthProtection(adapterHost.httpAdapter.getInstance(), clock);
    }
  }
}
