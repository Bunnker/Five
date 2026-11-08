import {
  Body,
  Controller,
  Get,
  HttpCode,
  Inject,
  Param,
  Post,
  Put,
  Query,
  Req,
  Res,
} from "@nestjs/common";
import { isContractSchema } from "@five/api-contract/outfit-library";
import type { AdminProtectionRequest } from "../admin-http/admin-request-protection";
import { isFortuneDate } from "../today/public-route-params";
import { FAVORITES_SERVICE, FavoritesService } from "../favorites/favorites.service";
import { USER_OPERATIONS, UserOperationsService } from "./user-operations.service";
import { failure, success, type UserResult, type UserWriteContext } from "./user-operations.store";
import {
  prepareUserReply,
  userError,
  userResponse,
  validUserId,
  validOperationKey,
  queryOffset,
  type UserReply,
} from "./user-operations.http";
@Controller("admin/api/v1")
export class AdminUsersController {
  constructor(
    @Inject(USER_OPERATIONS) private readonly users: UserOperationsService,
    @Inject(FAVORITES_SERVICE) private readonly favorites: FavoritesService,
  ) {}
  private async run(
    req: AdminProtectionRequest,
    reply: UserReply,
    work: () => Promise<UserResult<unknown>>,
  ) {
    const requestId = prepareUserReply(reply, req.adminRequestId);
    if (!req.adminPrincipal)
      return userError(reply, requestId, "UNAUTHENTICATED", 401, "请登录后台。");
    try {
      return userResponse(reply, requestId, await work());
    } catch {
      return userError(
        reply,
        requestId,
        "ADMIN_SERVICE_UNAVAILABLE",
        503,
        "用户管理暂不可用，请重试。",
      );
    }
  }
  private context(req: AdminProtectionRequest): UserWriteContext | null {
    const key = req.headers["idempotency-key"];
    if (!req.adminPrincipal || !validOperationKey(key)) return null;
    return {
      actorId: req.adminPrincipal.accountId,
      actorKind: "admin",
      key,
      requestId: req.adminRequestId ?? "admin-user-request",
      now: this.users.now(),
    };
  }
  @Get("users") list(
    @Query() q: Record<string, unknown>,
    @Req() req: AdminProtectionRequest,
    @Res({ passthrough: true }) reply: UserReply,
  ) {
    return this.run(req, reply, async () => {
      const offset = queryOffset(q);
      if (
        offset === null ||
        Object.keys(q).some(
          (k) => !["offset", "q", "status", "audience", "deletionRequested"].includes(k),
        ) ||
        (q.q !== undefined && (typeof q.q !== "string" || q.q.length > 80)) ||
        (q.status !== undefined && !isContractSchema("UserAccountStatus", q.status)) ||
        (q.audience !== undefined && !isContractSchema("UserAudience", q.audience)) ||
        (q.deletionRequested !== undefined && q.deletionRequested !== "true")
      )
        return failure("INVALID_ARGUMENT");
      return success(
        await this.users.store.list(
          {
            offset,
            q: q.q as string | undefined,
            status: q.status as "active" | "suspended" | "closed" | undefined,
            audience: q.audience as "all" | "women" | "men" | undefined,
            deletionRequested: q.deletionRequested === "true",
          },
          this.users.now(),
        ),
      );
    });
  }
  @Get("users/:userId") detail(
    @Param("userId") id: string,
    @Req() req: AdminProtectionRequest,
    @Res({ passthrough: true }) reply: UserReply,
  ) {
    return this.run(req, reply, async () => {
      if (!validUserId(id)) return failure("INVALID_ARGUMENT");
      const value = await this.users.store.detail(id);
      return value ? success(value) : failure("USER_NOT_FOUND");
    });
  }
  @Get("users/:userId/favorites") favoriteList(
    @Param("userId") id: string,
    @Query() q: Record<string, unknown>,
    @Req() req: AdminProtectionRequest,
    @Res({ passthrough: true }) reply: UserReply,
  ) {
    return this.run(req, reply, async () => {
      const offset = queryOffset(q);
      if (
        !validUserId(id) ||
        offset === null ||
        offset > 100 ||
        Object.keys(q).some((k) => k !== "offset")
      )
        return failure("INVALID_ARGUMENT");
      return (await this.users.store.get(id))
        ? success(await this.favorites.list(id, offset))
        : failure("USER_NOT_FOUND");
    });
  }
  @Get("users/:userId/recommendations/:fortuneDate") recommendations(
    @Param("userId") id: string,
    @Param("fortuneDate") date: string,
    @Req() req: AdminProtectionRequest,
    @Res({ passthrough: true }) reply: UserReply,
  ) {
    return this.run(req, reply, async () =>
      !validUserId(id) || !isFortuneDate(date)
        ? failure("INVALID_ARGUMENT")
        : this.users.recommendations(id, date),
    );
  }
  @Post("users/:userId/actions")
  @HttpCode(200)
  action(
    @Param("userId") id: string,
    @Body() body: unknown,
    @Req() req: AdminProtectionRequest,
    @Res({ passthrough: true }) reply: UserReply,
  ) {
    return this.run(req, reply, async () => {
      const c = this.context(req);
      return !c ||
        !validUserId(id) ||
        !isContractSchema("AdminUserAction", body) ||
        !body.reason.trim()
        ? failure("INVALID_ARGUMENT")
        : this.users.adminAction(id, body, c);
    });
  }
  @Get("user-feedback") feedback(
    @Query() q: Record<string, unknown>,
    @Req() req: AdminProtectionRequest,
    @Res({ passthrough: true }) reply: UserReply,
  ) {
    return this.run(req, reply, async () => {
      const offset = queryOffset(q);
      if (
        offset === null ||
        Object.keys(q).some((k) => !["offset", "userId", "status"].includes(k)) ||
        (q.userId !== undefined && !validUserId(q.userId)) ||
        (q.status !== undefined &&
          !["received", "in_progress", "resolved"].includes(String(q.status)))
      )
        return failure("INVALID_ARGUMENT");
      return success(
        await this.users.store.feedbackList(
          offset,
          q.userId as string | undefined,
          q.status as "received" | "in_progress" | "resolved" | undefined,
        ),
      );
    });
  }
  @Put("user-feedback/:feedbackId") handleFeedback(
    @Param("feedbackId") id: string,
    @Body() body: unknown,
    @Req() req: AdminProtectionRequest,
    @Res({ passthrough: true }) reply: UserReply,
  ) {
    return this.run(req, reply, async () => {
      const c = this.context(req);
      return !c ||
        !/^[-a-zA-Z0-9_:]{1,128}$/.test(id) ||
        !isContractSchema("AdminUserFeedbackUpdate", body) ||
        !body.handlingNote.trim()
        ? failure("INVALID_ARGUMENT")
        : this.users.updateFeedback(id, body, c);
    });
  }
}
