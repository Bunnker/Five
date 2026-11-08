import { Body, Controller, Delete, Get, Headers, Post, Res } from "@nestjs/common";
import { isWechatLoginRequest } from "@five/api-contract/wechat-auth";

import { resolveHttpRequestId } from "../http/request-id";
import {
  parseWechatBearer,
  WechatAuthService,
  type WechatAuthFailure,
} from "./wechat-auth.service";
import { wechatError } from "./wechat-auth.http";

interface AuthReply {
  header(name: string, value: string | number): unknown;
  status(code: number): unknown;
}

function prepareReply(reply: AuthReply, incomingId: string | undefined): string {
  const requestId = resolveHttpRequestId(incomingId);
  reply.header("Cache-Control", "no-store");
  reply.header("X-Request-Id", requestId);
  return requestId;
}

function failureReply(reply: AuthReply, code: WechatAuthFailure, requestId: string) {
  reply.status(code === "WECHAT_AUTH_UNAVAILABLE" ? 503 : 401);
  if (code === "WECHAT_AUTH_UNAVAILABLE") reply.header("Retry-After", 30);
  return wechatError(code, requestId);
}

@Controller("api/v1/auth")
export class WechatAuthController {
  constructor(private readonly service: WechatAuthService) {}

  @Post("wechat/sessions")
  async login(
    @Body() body: unknown,
    @Headers("x-request-id") incomingId: string | undefined,
    @Res({ passthrough: true }) reply: AuthReply,
  ) {
    const requestId = prepareReply(reply, incomingId);
    if (!isWechatLoginRequest(body)) {
      reply.status(400);
      return wechatError("INVALID_ARGUMENT", requestId);
    }
    const result = await this.service.login(body.code);
    if (result.kind === "failure") return failureReply(reply, result.code, requestId);
    reply.status(200);
    return result.value;
  }

  @Get("session")
  async session(
    @Headers("authorization") authorization: string | undefined,
    @Headers("x-request-id") incomingId: string | undefined,
    @Res({ passthrough: true }) reply: AuthReply,
  ) {
    const requestId = prepareReply(reply, incomingId);
    const token = parseWechatBearer(authorization);
    if (token === null) return failureReply(reply, "UNAUTHENTICATED", requestId);
    const result = await this.service.session(token);
    return result.kind === "failure" ? failureReply(reply, result.code, requestId) : result.value;
  }

  @Delete("session")
  async logout(
    @Headers("authorization") authorization: string | undefined,
    @Headers("x-request-id") incomingId: string | undefined,
    @Res({ passthrough: true }) reply: AuthReply,
  ) {
    const requestId = prepareReply(reply, incomingId);
    const token = parseWechatBearer(authorization);
    if (token === null) return failureReply(reply, "UNAUTHENTICATED", requestId);
    const result = await this.service.logout(token);
    if (result.kind === "failure") return failureReply(reply, result.code, requestId);
    reply.status(204);
    return undefined;
  }
}
