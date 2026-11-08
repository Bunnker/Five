import type { components } from "@five/api-contract";
import { resolveHttpRequestId } from "../http/request-id";
import type { UserFailure, UserResult } from "./user-operations.store";
export interface UserReply {
  header(name: string, value: string): unknown;
  status(code: number): unknown;
}
const messages: Record<UserFailure, string> = {
  USER_NOT_FOUND: "用户或反馈不存在。",
  USER_ACCOUNT_RESTRICTED: "账号当前不可用，请联系管理员。",
  USER_REVISION_CONFLICT: "信息已被更新，请刷新后重试。",
  USER_OPERATION_CONFLICT: "操作条件已变化或请求已使用，请刷新后重试。",
  USER_PREFERENCE_UNAVAILABLE: "所选人群暂未备齐三套穿搭，请选择其他偏好。",
  INVALID_ARGUMENT: "填写信息或头像格式不正确。",
  RATE_LIMITED: "反馈提交过于频繁，请稍后再试。",
};
export function prepareUserReply(reply: UserReply, id?: string) {
  reply.header("Cache-Control", "no-store");
  reply.header("X-Content-Type-Options", "nosniff");
  const requestId = resolveHttpRequestId(id);
  reply.header("X-Request-Id", requestId);
  return requestId;
}
export function userError(
  reply: UserReply,
  requestId: string,
  code: components["schemas"]["ErrorCode"],
  status: number,
  message: string,
) {
  reply.status(status);
  return { error: { code, message, requestId, details: {}, retryable: status >= 500 } };
}
export function userResponse<T>(reply: UserReply, id: string, result: UserResult<T>) {
  if (result.ok) return result.value;
  return userError(
    reply,
    id,
    result.code,
    result.code === "USER_NOT_FOUND"
      ? 404
      : result.code === "INVALID_ARGUMENT"
        ? 400
        : result.code === "RATE_LIMITED"
          ? 429
          : 409,
    messages[result.code],
  );
}
export const validUserId = (id: unknown): id is string =>
  typeof id === "string" &&
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(id);
export const validOperationKey = (key: unknown): key is string =>
  typeof key === "string" && /^[A-Za-z0-9:_-]{8,128}$/.test(key);
export function queryOffset(q: Record<string, unknown>): number | null {
  const s = q.offset ?? "0";
  return typeof s === "string" && /^\d{1,5}$/.test(s) && Number(s) <= 10000 ? Number(s) : null;
}
