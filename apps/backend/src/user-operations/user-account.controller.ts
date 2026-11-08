import {
  Body,
  Controller,
  Get,
  Headers,
  HttpCode,
  Inject,
  Optional,
  Param,
  Post,
  Put,
  Query,
  Res,
} from "@nestjs/common";
import { isContractSchema } from "@five/api-contract/outfit-library";
import { parseWechatBearer, WechatAuthService } from "../wechat-auth/wechat-auth.service";
import { isFortuneDate } from "../today/public-route-params";
import { USER_OPERATIONS, UserOperationsService } from "./user-operations.service";
import { USER_POINTS, UserPointsService } from "./user-points.service";
import { failure, type UserResult, type UserWriteContext } from "./user-operations.store";
import {
  prepareUserReply,
  userError,
  userResponse,
  validOperationKey,
  queryOffset,
  type UserReply,
} from "./user-operations.http";
@Controller("api/v1/me")
export class UserAccountController {
  constructor(
    private readonly auth: WechatAuthService,
    @Inject(USER_OPERATIONS) private readonly users: UserOperationsService,
    @Optional() @Inject(USER_POINTS) private readonly points: UserPointsService | undefined,
  ) {}
  private async run(
    auth: string | undefined,
    id: string | undefined,
    reply: UserReply,
    work: (id: string, requestId: string) => Promise<UserResult<unknown>>,
  ) {
    const requestId = prepareUserReply(reply, id);
    try {
      const token = parseWechatBearer(auth);
      if (!token) return userError(reply, requestId, "UNAUTHENTICATED", 401, "请先微信登录。");
      const session = await this.auth.session(token);
      if (session.kind === "failure")
        return userError(
          reply,
          requestId,
          session.code,
          session.code === "WECHAT_AUTH_UNAVAILABLE" ? 503 : 401,
          "登录已失效或账号不可用，请重新登录。",
        );
      return userResponse(reply, requestId, await work(session.value.user.id, requestId));
    } catch {
      return userError(
        reply,
        requestId,
        "WECHAT_AUTH_UNAVAILABLE",
        503,
        "用户服务暂不可用，请稍后重试。",
      );
    }
  }
  private context(userId: string, key: string, requestId: string): UserWriteContext {
    return { actorId: userId, actorKind: "user", key, requestId, now: this.users.now() };
  }
  @Get("profile") profile(
    @Headers("authorization") auth: string | undefined,
    @Headers("x-request-id") id: string | undefined,
    @Res({ passthrough: true }) reply: UserReply,
  ) {
    return this.run(auth, id, reply, (user) => this.users.profile(user));
  }
  @Get("points") pointsBalance(
    @Headers("authorization") auth: string | undefined,
    @Headers("x-request-id") id: string | undefined,
    @Res({ passthrough: true }) reply: UserReply,
  ) {
    return this.run(auth, id, reply, (user) =>
      this.points ? this.points.get(user) : Promise.reject(new Error("points unavailable")),
    );
  }
  @Post("points/events")
  @HttpCode(200)
  pointEvent(
    @Headers("authorization") auth: string | undefined,
    @Headers("x-request-id") id: string | undefined,
    @Headers("idempotency-key") key: string | undefined,
    @Body() body: unknown,
    @Res({ passthrough: true }) reply: UserReply,
  ) {
    return this.run(auth, id, reply, async (user) =>
      !validOperationKey(key) || !isContractSchema("UserPointEventCreate", body)
        ? failure("INVALID_ARGUMENT")
        : this.points
          ? this.points.award(user, body.kind, key)
          : Promise.reject(new Error("points unavailable")),
    );
  }
  @Put("profile") update(
    @Headers("authorization") auth: string | undefined,
    @Headers("x-request-id") id: string | undefined,
    @Headers("idempotency-key") key: string | undefined,
    @Body() body: unknown,
    @Res({ passthrough: true }) reply: UserReply,
  ) {
    return this.run(auth, id, reply, async (user, requestId) =>
      !validOperationKey(key) || !isContractSchema("UserProfileUpdate", body)
        ? failure("INVALID_ARGUMENT")
        : this.users.update(user, body, this.context(user, key, requestId)),
    );
  }
  @Post("account-requests")
  @HttpCode(200)
  account(
    @Headers("authorization") auth: string | undefined,
    @Headers("x-request-id") id: string | undefined,
    @Headers("idempotency-key") key: string | undefined,
    @Body() body: unknown,
    @Res({ passthrough: true }) reply: UserReply,
  ) {
    return this.run(auth, id, reply, async (user, requestId) =>
      !validOperationKey(key) ||
      !isContractSchema("UserAccountRequest", body) ||
      !body.reason.trim()
        ? failure("INVALID_ARGUMENT")
        : this.users.accountRequest(user, body, this.context(user, key, requestId)),
    );
  }
  @Get("recommendations/:fortuneDate") recommendations(
    @Headers("authorization") auth: string | undefined,
    @Headers("x-request-id") id: string | undefined,
    @Param("fortuneDate") date: string,
    @Res({ passthrough: true }) reply: UserReply,
  ) {
    return this.run(auth, id, reply, async (user) =>
      !isFortuneDate(date) ? failure("INVALID_ARGUMENT") : this.users.recommendations(user, date),
    );
  }
  @Get("feedback") feedback(
    @Headers("authorization") auth: string | undefined,
    @Headers("x-request-id") id: string | undefined,
    @Query() q: Record<string, unknown>,
    @Res({ passthrough: true }) reply: UserReply,
  ) {
    return this.run(auth, id, reply, async (user) => {
      const offset = queryOffset(q);
      return offset === null || Object.keys(q).some((k) => k !== "offset")
        ? failure("INVALID_ARGUMENT")
        : { ok: true, value: await this.users.store.feedbackList(offset, user) };
    });
  }
  @Post("feedback")
  @HttpCode(200)
  createFeedback(
    @Headers("authorization") auth: string | undefined,
    @Headers("x-request-id") id: string | undefined,
    @Headers("idempotency-key") key: string | undefined,
    @Body() body: unknown,
    @Res({ passthrough: true }) reply: UserReply,
  ) {
    return this.run(auth, id, reply, async (user, requestId) =>
      !validOperationKey(key) ||
      !isContractSchema("UserFeedbackCreate", body) ||
      !body.message.trim()
        ? failure("INVALID_ARGUMENT")
        : this.users.createFeedback(user, body, this.context(user, key, requestId)),
    );
  }
}
