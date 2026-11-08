import {
  Controller,
  Get,
  Headers,
  Inject,
  Param,
  Query,
  Res,
  StreamableFile,
} from "@nestjs/common";
import { resolveHttpRequestId } from "../http/request-id";
import { isFortuneDate, isOpaquePublicValue } from "../today/public-route-params";
import type { DailyContentHttpReply } from "../today/daily-content.controller";
import { ShareCoverService } from "./share-cover.service";

@Controller("api/v1/share-covers")
export class ShareCoverController {
  constructor(@Inject(ShareCoverService) private readonly service: ShareCoverService) {}

  @Get(":fortuneDate/:contentVersion/:format")
  async get(
    @Param("fortuneDate") date: string,
    @Param("contentVersion") version: string,
    @Param("format") format: string,
    @Query("audience") audience: unknown,
    @Headers("x-request-id") incomingId: string | undefined,
    @Res({ passthrough: true }) reply: DailyContentHttpReply,
  ) {
    const requestId = resolveHttpRequestId(incomingId);
    reply.header("Cache-Control", "no-store");
    reply.header("X-Request-Id", requestId);
    if (
      (audience !== undefined && audience !== "women" && audience !== "men") ||
      !isFortuneDate(date) ||
      !isOpaquePublicValue(version) ||
      (format !== "friend" && format !== "timeline")
    ) {
      reply.status(404);
      return null;
    }
    try {
      const body = await this.service.read(date, version, format, audience);
      if (!body) {
        reply.status(404);
        return null;
      }
      reply.header("Content-Type", "image/png");
      reply.header("X-Content-Type-Options", "nosniff");
      reply.status(200);
      return new StreamableFile(body);
    } catch {
      reply.status(503);
      return {
        error: {
          code: "CONTENT_NOT_READY",
          message: "分享封面暂不可用",
          requestId,
          retryable: true,
          details: {},
        },
      };
    }
  }
}
