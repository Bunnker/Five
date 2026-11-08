import { Body, Controller, Inject, Param, Put, Req, Res } from "@nestjs/common";
import type { PostgresDayColorBasisStore } from "../day-correction/postgres-day-color-basis.store";
import { RequestContextResolver } from "../request-context/request-context-resolver";
import {
  formatDayCorrectionEtag,
  isIdempotencyKey,
  isOpaqueAdminId,
  parseDayCorrectionEtag,
} from "./admin-content.validation";
import { adminErrorEnvelope, type AdminHttpReply } from "./admin-http";
import { DAY_COLOR_BASIS_STORE } from "./admin-http.providers";
import type { AdminProtectionRequest } from "./admin-request-protection";

@Controller("admin/api/v1/day-corrections")
export class AdminDayColorBasisController {
  constructor(
    @Inject(DAY_COLOR_BASIS_STORE)
    private readonly store: Pick<PostgresDayColorBasisStore, "change">,
    @Inject(RequestContextResolver) private readonly resolver: RequestContextResolver,
  ) {}

  @Put(":correctionId/color-basis")
  async change(
    @Param("correctionId") correctionId: string,
    @Body() command: unknown,
    @Req() request: AdminProtectionRequest,
    @Res({ passthrough: true }) reply: AdminHttpReply,
  ) {
    const requestId = request.adminRequestId ?? "color-basis-request-unavailable";
    const fail = (
      status: number,
      code: Parameters<typeof adminErrorEnvelope>[0],
      message: string,
    ) => {
      reply.status(status);
      return adminErrorEnvelope(code, message, requestId);
    };
    if (request.adminPrincipal === undefined)
      return fail(401, "UNAUTHENTICATED", "后台会话不存在或已失效。");
    if (request.headers["if-match"] === undefined)
      return fail(428, "PRECONDITION_REQUIRED", "请先读取当天最新内容，再修改配色依据。");
    const revision = parseDayCorrectionEtag(request.headers["if-match"]);
    const key = request.headers["idempotency-key"];
    if (!isOpaqueAdminId(correctionId) || revision === null || !isIdempotencyKey(key))
      return fail(400, "INVALID_ARGUMENT", "日期工作副本、修订标识或操作编号无效。");
    const result = await this.store.change({
      correctionId,
      command,
      expectedRevision: revision,
      actorId: request.adminPrincipal.accountId,
      requestId,
      idempotencyKey: key,
      occurredAt: this.resolver.resolve().responseGeneratedAt,
    });
    if (result.kind === "updated" || result.kind === "existing") {
      reply.header("ETag", formatDayCorrectionEtag(result.result));
      reply.status(200);
      return result.result;
    }
    switch (result.kind) {
      case "invalid_argument":
        return fail(400, "INVALID_ARGUMENT", "请选择人工配色依据或恢复自动，并填写修改原因。");
      case "invalid_state":
        return fail(
          409,
          "INVALID_STATE_TRANSITION",
          "当前工作副本不能修改配色依据，请重新打开当天内容。",
        );
      case "not_found":
        return fail(404, "RESOURCE_NOT_FOUND", "当天工作副本不存在。");
      case "idempotency_conflict":
        return fail(409, "IDEMPOTENCY_KEY_REUSED", "这个操作编号已用于另一项修改。");
      case "revision_mismatch":
        reply.header("ETag", formatDayCorrectionEtag(result.revision));
        return fail(412, "REVISION_MISMATCH", "当天内容已更新，请刷新后重试。");
    }
  }
}
