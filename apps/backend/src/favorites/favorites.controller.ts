import {
  Body,
  Controller,
  Delete,
  Get,
  Headers,
  Inject,
  Param,
  Put,
  Query,
  Res,
} from "@nestjs/common";
import type { components } from "@five/api-contract";
import { parseWechatBearer, WechatAuthService } from "../wechat-auth/wechat-auth.service";
import { resolveHttpRequestId } from "../http/request-id";
import { isFortuneDate, isOpaquePublicValue } from "../today/public-route-params";
import { FAVORITES_SERVICE, FavoritesService } from "./favorites.service";
interface Reply {
  header(name: string, value: string): unknown;
  status(code: number): unknown;
}
type Code = components["schemas"]["ErrorCode"];
@Controller("api/v1/me/favorites")
export class FavoritesController {
  constructor(
    private readonly auth: WechatAuthService,
    @Inject(FAVORITES_SERVICE) private readonly favorites: FavoritesService,
  ) {}
  private async run(
    auth: string | undefined,
    id: string | undefined,
    reply: Reply,
    action: (userId: string) => Promise<unknown>,
  ) {
    const requestId = resolveHttpRequestId(id);
    reply.header("Cache-Control", "no-store");
    reply.header("X-Request-Id", requestId);
    const error = (code: Code, status: number, message: string) => {
      reply.status(status);
      return { error: { code, message, details: {}, requestId, retryable: status >= 500 } };
    };
    try {
      const token = parseWechatBearer(auth);
      if (!token) return error("UNAUTHENTICATED", 401, "请先微信登录。");
      const session = await this.auth.session(token);
      if (session.kind === "failure")
        return error(
          session.code,
          session.code === "UNAUTHENTICATED" ? 401 : 503,
          "登录已失效或暂不可用，请重试。",
        );
      const result = await action(session.value.user.id);
      if (result === "invalid") return error("INVALID_ARGUMENT", 400, "收藏信息格式不正确。");
      if (result === "missing") return error("LOOK_NOT_FOUND", 404, "这套穿搭暂不可用。");
      if (result === "changed")
        return error("CONTENT_VERSION_CHANGED", 409, "穿搭已更新，请重新打开后收藏。");
      if (result === "full")
        return error("FAVORITES_LIMIT_REACHED", 409, "最多收藏100套，请先移除一些收藏。");
      return result;
    } catch {
      return error("WECHAT_AUTH_UNAVAILABLE", 503, "收藏暂时不可用，请稍后重试。");
    }
  }
  @Get() list(
    @Headers("authorization") auth: string | undefined,
    @Headers("x-request-id") id: string | undefined,
    @Query() query: Record<string, unknown>,
    @Res({ passthrough: true }) reply: Reply,
  ) {
    return this.run(auth, id, reply, async (user) => {
      const offset = query.offset ?? "0";
      if (
        Object.keys(query).some((k) => k !== "offset") ||
        typeof offset !== "string" ||
        !/^\d{1,3}$/.test(offset) ||
        Number(offset) > 100
      )
        return "invalid";
      return this.favorites.list(user, Number(offset));
    });
  }
  @Get(":fortuneDate/:lookId") state(
    @Headers("authorization") auth: string | undefined,
    @Headers("x-request-id") id: string | undefined,
    @Param("fortuneDate") date: string,
    @Param("lookId") lookId: string,
    @Res({ passthrough: true }) reply: Reply,
  ) {
    return this.run(auth, id, reply, async (user) =>
      !isFortuneDate(date) || !isOpaquePublicValue(lookId)
        ? "invalid"
        : this.favorites.state(user, date, lookId),
    );
  }
  @Put(":fortuneDate/:lookId") save(
    @Headers("authorization") auth: string | undefined,
    @Headers("x-request-id") id: string | undefined,
    @Param("fortuneDate") date: string,
    @Param("lookId") lookId: string,
    @Body() body: unknown,
    @Res({ passthrough: true }) reply: Reply,
  ) {
    return this.run(auth, id, reply, async (user) => {
      if (
        !isFortuneDate(date) ||
        !isOpaquePublicValue(lookId) ||
        !body ||
        typeof body !== "object" ||
        Array.isArray(body) ||
        Object.keys(body).length !== 1 ||
        !("contentVersion" in body) ||
        !isOpaquePublicValue(body.contentVersion)
      )
        return "invalid";
      const result = await this.favorites.save(user, date, lookId, body.contentVersion);
      return result === "saved" ? { saved: true, contentVersion: body.contentVersion } : result;
    });
  }
  @Delete(":fortuneDate/:lookId") remove(
    @Headers("authorization") auth: string | undefined,
    @Headers("x-request-id") id: string | undefined,
    @Param("fortuneDate") date: string,
    @Param("lookId") lookId: string,
    @Res({ passthrough: true }) reply: Reply,
  ) {
    return this.run(auth, id, reply, async (user) => {
      if (!isFortuneDate(date) || !isOpaquePublicValue(lookId)) return "invalid";
      await this.favorites.remove(user, date, lookId);
      reply.status(204);
      return undefined;
    });
  }
}
