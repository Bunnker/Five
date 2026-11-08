import { Body, Controller, Get, Inject, Param, Post, Query, Req, Res } from "@nestjs/common";
import { ImageInspectionService } from "../outfit-library/image-inspection.service";
import { RequestContextResolver } from "../request-context/request-context-resolver";
import type { LibraryResult } from "../outfit-library/outfit-library.types";
import { adminErrorEnvelope, type AdminHttpReply } from "./admin-http";
import type { AdminProtectionRequest } from "./admin-request-protection";
import { isIdempotencyKey } from "./admin-content.validation";

@Controller("admin/api/v1/outfit-images")
export class AdminImageInspectionController {
  constructor(
    @Inject(ImageInspectionService) private readonly service: ImageInspectionService,
    @Inject(RequestContextResolver) private readonly resolver: RequestContextResolver,
  ) {}
  private fail(
    request: AdminProtectionRequest,
    reply: AdminHttpReply,
    status: number,
    code: Parameters<typeof adminErrorEnvelope>[0],
    message: string,
  ) {
    reply.status(status);
    return adminErrorEnvelope(
      code,
      message,
      request.adminRequestId ?? "image-inspection-request-unavailable",
    );
  }
  private result<T>(
    request: AdminProtectionRequest,
    reply: AdminHttpReply,
    result: LibraryResult<T>,
  ) {
    if (result.kind === "ok") {
      reply.status(200);
      if (result.etag) reply.header("ETag", result.etag);
      return result.value;
    }
    if (result.kind === "not_found")
      return this.fail(request, reply, 404, "RESOURCE_NOT_FOUND", "图片素材不存在。");
    if (result.kind === "revision_mismatch") {
      reply.header("ETag", result.etag);
      return this.fail(
        request,
        reply,
        412,
        "REVISION_MISMATCH",
        "素材或检查记录已有更新，输入已保留，请核对最新记录。",
      );
    }
    if (result.kind === "idempotency_conflict")
      return this.fail(
        request,
        reply,
        409,
        "IDEMPOTENCY_KEY_REUSED",
        "操作编号已用于另一份检查，请先确认原结果。",
      );
    if (result.kind === "invalid_argument")
      return this.fail(request, reply, 400, "INVALID_ARGUMENT", result.message);
    return this.fail(request, reply, 409, "INVALID_STATE_TRANSITION", "当前检查暂不可保存。");
  }
  @Get(":assetId/inspections")
  async read(
    @Param("assetId") assetId: string,
    @Query() query: unknown,
    @Req() request: AdminProtectionRequest,
    @Res({ passthrough: true }) reply: AdminHttpReply,
  ) {
    if (!request.adminPrincipal)
      return this.fail(request, reply, 401, "UNAUTHENTICATED", "后台会话不存在或已失效。");
    return this.result(request, reply, await this.service.read(assetId, query));
  }
  @Post(":assetId/inspections")
  async append(
    @Param("assetId") assetId: string,
    @Body() body: unknown,
    @Req() request: AdminProtectionRequest,
    @Res({ passthrough: true }) reply: AdminHttpReply,
  ) {
    if (!request.adminPrincipal)
      return this.fail(request, reply, 401, "UNAUTHENTICATED", "后台会话不存在或已失效。");
    const etag = request.headers["if-match"],
      key = request.headers["idempotency-key"];
    if (etag === undefined)
      return this.fail(request, reply, 428, "PRECONDITION_REQUIRED", "请先读取当前检查记录。");
    if (typeof etag !== "string" || !/^"[^"\r\n]{1,254}"$/u.test(etag) || !isIdempotencyKey(key))
      return this.fail(request, reply, 400, "INVALID_ARGUMENT", "检查修订或操作编号无效。");
    return this.result(
      request,
      reply,
      await this.service.append(assetId, body, {
        actorId: request.adminPrincipal.accountId,
        requestId: request.adminRequestId ?? "image-inspection-request-unavailable",
        occurredAt: this.resolver.resolve().responseGeneratedAt,
        ifMatch: etag,
        idempotencyKey: key,
      }),
    );
  }
}
