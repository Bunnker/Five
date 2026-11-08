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

@Controller("api/v1")
export class MiniProgramPosterController {
  constructor(@Inject(ShareCoverService) private readonly service: ShareCoverService) {}

  @Get("mini-program-posters/:fortuneDate/:contentVersion")
  async poster(
    @Param("fortuneDate") date: string,
    @Param("contentVersion") version: string,
    @Query("audience") audience: unknown,
    @Headers("x-request-id") incomingId: string | undefined,
    @Res({ passthrough: true }) reply: DailyContentHttpReply,
  ) {
    return this.respond(reply, incomingId, async () => {
      if (
        !isFortuneDate(date) ||
        !isOpaquePublicValue(version) ||
        (audience !== undefined && audience !== "women" && audience !== "men")
      )
        return null;
      const bytes = await this.service.poster(date, version, audience);
      if (!bytes) return null;
      reply.header("Content-Type", "image/png");
      reply.header("X-Content-Type-Options", "nosniff");
      return new StreamableFile(bytes);
    });
  }

  @Get("mini-program-poster-entries/:scene")
  async landing(
    @Param("scene") scene: string,
    @Headers("x-request-id") incomingId: string | undefined,
    @Res({ passthrough: true }) reply: DailyContentHttpReply,
  ) {
    return this.respond(reply, incomingId, () => this.service.landing(scene));
  }

  private async respond<T>(
    reply: DailyContentHttpReply,
    incomingId: string | undefined,
    read: () => Promise<T | null>,
  ) {
    const requestId = resolveHttpRequestId(incomingId);
    reply.header("Cache-Control", "no-store");
    reply.header("X-Request-Id", requestId);
    try {
      const result = await read();
      reply.status(result ? 200 : 404);
      return result;
    } catch {
      reply.status(503);
      return {
        error: {
          code: "CONTENT_NOT_READY",
          message: "海报暂不可用，请稍后重试。",
          requestId,
          retryable: true,
          details: {},
        },
      };
    }
  }
}
