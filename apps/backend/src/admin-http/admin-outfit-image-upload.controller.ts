import { Controller, Inject, Post, Req, Res } from "@nestjs/common";
import { RequestContextResolver } from "../request-context/request-context-resolver";
import { OutfitImageIntake } from "../outfit-library/outfit-image-intake";
import { isIdempotencyKey } from "./admin-content.validation";
import { adminErrorEnvelope, type AdminHttpReply } from "./admin-http";
import { readImageUpload, type AdminImageMultipartRequest } from "./admin-image-multipart";
import type { AdminProtectionRequest } from "./admin-request-protection";

@Controller("admin/api/v1/outfit-images")
export class AdminOutfitImageUploadController {
  constructor(
    @Inject(OutfitImageIntake) private readonly images: OutfitImageIntake,
    @Inject(RequestContextResolver) private readonly resolver: RequestContextResolver,
  ) {}

  @Post()
  async upload(
    @Req() request: AdminProtectionRequest & AdminImageMultipartRequest,
    @Res({ passthrough: true }) reply: AdminHttpReply,
  ) {
    const requestId = request.adminRequestId ?? "image-intake-request-unavailable";
    const fail = (
      status: number,
      code: Parameters<typeof adminErrorEnvelope>[0],
      message: string,
    ) => {
      reply.status(status);
      return adminErrorEnvelope(code, message, requestId);
    };
    if (!request.adminPrincipal) return fail(401, "UNAUTHENTICATED", "后台会话不存在或已失效。");
    const key = request.headers["idempotency-key"];
    if (!isIdempotencyKey(key)) return fail(400, "INVALID_ARGUMENT", "上传请求标识无效。");
    const upload = await readImageUpload(request, false);
    if (!upload.ok)
      return upload.tooLarge
        ? fail(413, "IMAGE_FILE_TOO_LARGE", "图片超过8MiB限制。")
        : fail(400, "IMAGE_FILE_INVALID", "图片或来源信息格式无效。");
    const result = await this.images.upload({
      bytes: upload.bytes,
      declaredMediaType: upload.mediaType,
      metadata: upload.metadata,
      context: {
        actorId: request.adminPrincipal.accountId,
        requestId,
        idempotencyKey: key,
        occurredAt: this.resolver.resolve().responseGeneratedAt,
      },
    });
    if (result.kind === "ok") {
      reply.status(result.value.reused ? 200 : 201);
      return result.value;
    }
    if (result.kind === "idempotency_conflict")
      return fail(409, "IDEMPOTENCY_KEY_REUSED", "上传标识已用于另一个文件或来源，请核对原结果。");
    if (result.kind === "invalid_metadata")
      return fail(400, "INVALID_ARGUMENT", "来源信息不完整或格式无效。");
    if (result.code === "too_large") return fail(413, "IMAGE_FILE_TOO_LARGE", "图片超过8MiB限制。");
    if (result.code === "unsupported_media_type")
      return fail(415, "IMAGE_MEDIA_TYPE_UNSUPPORTED", "仅支持PNG、JPEG、WebP和AVIF图片。");
    return fail(400, "IMAGE_FILE_INVALID", "图片无法解码或格式声明与文件不符。");
  }
}
