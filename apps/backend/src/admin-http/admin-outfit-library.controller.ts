import { Body, Controller, Get, Inject, Param, Post, Put, Query, Req, Res } from "@nestjs/common";

import type { OutfitLibraryService } from "../outfit-library/outfit-library.service";
import type { LibraryResult, LibraryWriteContext } from "../outfit-library/outfit-library.types";
import { RequestContextResolver } from "../request-context/request-context-resolver";
import {
  formatDayCorrectionEtag,
  parseDayCorrectionEtag,
  isIdempotencyKey,
} from "./admin-content.validation";
import { adminErrorEnvelope, type AdminErrorEnvelope, type AdminHttpReply } from "./admin-http";
import { OUTFIT_LIBRARY_SERVICE } from "./admin-http.providers";
import type { AdminProtectionRequest } from "./admin-request-protection";

@Controller("admin/api/v1")
export class AdminOutfitLibraryController {
  constructor(
    @Inject(OUTFIT_LIBRARY_SERVICE) private readonly library: OutfitLibraryService,
    @Inject(RequestContextResolver) private readonly resolver: RequestContextResolver,
  ) {}

  private fail(
    request: AdminProtectionRequest,
    reply: AdminHttpReply,
    status: number,
    code: Parameters<typeof adminErrorEnvelope>[0],
    message: string,
  ): AdminErrorEnvelope {
    reply.status(status);
    return adminErrorEnvelope(
      code,
      message,
      request.adminRequestId ?? "outfit-request-unavailable",
    );
  }

  private async read(
    request: AdminProtectionRequest,
    reply: AdminHttpReply,
    work: () => Promise<LibraryResult<unknown>>,
  ): Promise<unknown> {
    if (request.adminPrincipal === undefined)
      return this.fail(request, reply, 401, "UNAUTHENTICATED", "后台会话不存在或已失效。");
    const result = await work();
    if (result.kind === "ok") {
      if (result.etag !== null) reply.header("ETag", result.etag);
      reply.status(result.accepted ? 202 : result.created ? 201 : 200);
      return result.value;
    }
    switch (result.kind) {
      case "invalid_state":
        return this.fail(request, reply, 409, "INVALID_STATE_TRANSITION", result.message);
      case "working_revision_mismatch":
        reply.header("ETag", formatDayCorrectionEtag(result.revision));
        return this.fail(
          request,
          reply,
          412,
          "REVISION_MISMATCH",
          "当天内容已更新，请刷新后重试。",
        );
      case "invalid_argument": {
        const response = this.fail(request, reply, 400, "INVALID_ARGUMENT", result.message);
        response.error.details = { fieldHint: result.message };
        return response;
      }
      case "not_found":
        return this.fail(request, reply, 404, "RESOURCE_NOT_FOUND", "搭配或素材不存在。");
      case "revision_mismatch":
        reply.header("ETag", result.etag);
        return this.fail(
          request,
          reply,
          412,
          "REVISION_MISMATCH",
          "内容已被更新，请刷新后再保存。",
        );
      case "idempotency_conflict":
        return this.fail(
          request,
          reply,
          409,
          "IDEMPOTENCY_KEY_REUSED",
          "该操作编号已用于另一项修改，请重新发起操作。",
        );
      case "ineligible": {
        const response = this.fail(request, reply, 422, "OUTFIT_NOT_ELIGIBLE", result.message);
        response.error.details = { reasons: result.reasons };
        return response;
      }
    }
  }

  private write(
    request: AdminProtectionRequest,
    reply: AdminHttpReply,
    update: boolean,
    work: (context: LibraryWriteContext) => Promise<LibraryResult<unknown>>,
  ): Promise<unknown> {
    if (request.adminPrincipal === undefined)
      return Promise.resolve(
        this.fail(request, reply, 401, "UNAUTHENTICATED", "后台会话不存在或已失效。"),
      );
    const ifMatch = request.headers["if-match"];
    if (update && ifMatch === undefined)
      return Promise.resolve(
        this.fail(request, reply, 428, "PRECONDITION_REQUIRED", "请先读取最新内容，再提交修改。"),
      );
    const key = request.headers["idempotency-key"];
    if (
      !isIdempotencyKey(key) ||
      (update && (typeof ifMatch !== "string" || !/^"[^"\r\n]{1,254}"$/u.test(ifMatch)))
    ) {
      return Promise.resolve(
        this.fail(request, reply, 400, "INVALID_ARGUMENT", "操作编号或内容修订标识无效。"),
      );
    }
    const context: LibraryWriteContext = {
      actorId: request.adminPrincipal.accountId,
      requestId: request.adminRequestId ?? "outfit-request-unavailable",
      occurredAt: this.resolver.resolve().responseGeneratedAt,
      idempotencyKey: key,
      ...(typeof ifMatch === "string" ? { ifMatch } : {}),
    };
    return this.read(request, reply, () => work(context));
  }

  @Get("outfit-templates")
  listTemplates(
    @Query() query: unknown,
    @Req() request: AdminProtectionRequest,
    @Res({ passthrough: true }) reply: AdminHttpReply,
  ) {
    return this.read(request, reply, () => this.library.list("templates", query));
  }

  @Get("day-corrections/:correctionId/outfits/:imageSlot")
  getSelection(
    @Param("correctionId") correctionId: string,
    @Param("imageSlot") imageSlot: string,
    @Query() query: unknown,
    @Req() request: AdminProtectionRequest,
    @Res({ passthrough: true }) reply: AdminHttpReply,
  ) {
    return this.read(request, reply, async () => {
      const result = await this.library.getSelection(correctionId, imageSlot, query);
      return result.kind !== "ok"
        ? result
        : {
            ...result,
            value: result.value.selection,
            etag: formatDayCorrectionEtag(result.value.revision),
          };
    });
  }

  @Put("day-corrections/:correctionId/outfits/:imageSlot")
  selectDayOutfit(
    @Param("correctionId") correctionId: string,
    @Param("imageSlot") imageSlot: string,
    @Body() body: unknown,
    @Req() request: AdminProtectionRequest,
    @Res({ passthrough: true }) reply: AdminHttpReply,
  ) {
    return this.write(request, reply, true, async (context) => {
      const revision = parseDayCorrectionEtag(context.ifMatch);
      if (revision === null)
        return { kind: "invalid_argument", message: "订正修订标识无效，请刷新后重试。" };
      const result = await this.library.selectDayOutfit(
        correctionId,
        imageSlot,
        body,
        revision,
        context,
      );
      return result.kind === "ok"
        ? { ...result, etag: formatDayCorrectionEtag(result.value) }
        : result;
    });
  }

  @Get("outfit-templates/:templateId")
  getTemplate(
    @Param("templateId") id: string,
    @Req() request: AdminProtectionRequest,
    @Res({ passthrough: true }) reply: AdminHttpReply,
  ) {
    return this.read(request, reply, () => this.library.getTemplate(id));
  }

  @Post("outfit-templates")
  createTemplate(
    @Body() body: unknown,
    @Req() request: AdminProtectionRequest,
    @Res({ passthrough: true }) reply: AdminHttpReply,
  ) {
    return this.write(request, reply, false, (context) =>
      this.library.createTemplate(body, context),
    );
  }

  @Put("outfit-templates/:templateId")
  saveTemplate(
    @Param("templateId") id: string,
    @Body() body: unknown,
    @Req() request: AdminProtectionRequest,
    @Res({ passthrough: true }) reply: AdminHttpReply,
  ) {
    return this.write(request, reply, true, (context) =>
      this.library.saveTemplate(id, body, context),
    );
  }

  @Post("outfit-templates/:templateId/versions")
  freezeTemplate(
    @Param("templateId") id: string,
    @Body() body: unknown,
    @Req() request: AdminProtectionRequest,
    @Res({ passthrough: true }) reply: AdminHttpReply,
  ) {
    return this.write(request, reply, true, (context) =>
      this.library.freezeTemplate(id, body, context),
    );
  }

  @Put("outfit-templates/:templateId/availability")
  availability(
    @Param("templateId") id: string,
    @Body() body: unknown,
    @Req() request: AdminProtectionRequest,
    @Res({ passthrough: true }) reply: AdminHttpReply,
  ) {
    return this.write(request, reply, true, (context) =>
      this.library.setTemplateAvailability(id, body, context),
    );
  }

  @Get("outfit-plans")
  listPlans(
    @Query() query: unknown,
    @Req() request: AdminProtectionRequest,
    @Res({ passthrough: true }) reply: AdminHttpReply,
  ) {
    return this.read(request, reply, () => this.library.list("plans", query));
  }

  @Get("outfit-plans/:planVersion")
  getPlan(
    @Param("planVersion") id: string,
    @Req() request: AdminProtectionRequest,
    @Res({ passthrough: true }) reply: AdminHttpReply,
  ) {
    return this.read(request, reply, () => this.library.getPlan(id));
  }

  @Post("outfit-plans")
  createPlan(
    @Body() body: unknown,
    @Req() request: AdminProtectionRequest,
    @Res({ passthrough: true }) reply: AdminHttpReply,
  ) {
    return this.write(request, reply, false, (context) => this.library.createPlan(body, context));
  }

  @Get("outfit-images")
  listImages(
    @Query() query: unknown,
    @Req() request: AdminProtectionRequest,
    @Res({ passthrough: true }) reply: AdminHttpReply,
  ) {
    return this.read(request, reply, () => this.library.list("images", query));
  }

  @Get("outfit-images/:assetId")
  getImage(
    @Param("assetId") id: string,
    @Req() request: AdminProtectionRequest,
    @Res({ passthrough: true }) reply: AdminHttpReply,
  ) {
    return this.read(request, reply, () => this.library.getImage(id));
  }

  @Put("outfit-images/:assetId")
  saveImage(
    @Param("assetId") id: string,
    @Body() body: unknown,
    @Req() request: AdminProtectionRequest,
    @Res({ passthrough: true }) reply: AdminHttpReply,
  ) {
    return this.write(request, reply, true, (context) => this.library.saveImage(id, body, context));
  }

  @Get("outfit-uses")
  listUses(
    @Query() query: unknown,
    @Req() request: AdminProtectionRequest,
    @Res({ passthrough: true }) reply: AdminHttpReply,
  ) {
    return this.read(request, reply, () => this.library.list("uses", query));
  }
}
