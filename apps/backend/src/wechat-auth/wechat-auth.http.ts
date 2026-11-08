import type { components } from "@five/api-contract";

export type WechatErrorCode = components["schemas"]["ErrorCode"];
export type WechatErrorEnvelope = components["schemas"]["ErrorEnvelope"];

export const WECHAT_LOGIN_PATH = "/api/v1/auth/wechat/sessions";
export const WECHAT_SESSION_PATH = "/api/v1/auth/session";

export function wechatError(code: WechatErrorCode, requestId: string): WechatErrorEnvelope {
  const messages: Partial<Record<WechatErrorCode, string>> = {
    INVALID_ARGUMENT: "登录信息格式无效，请重试。",
    AUTHENTICATION_FAILED: "微信登录凭证已失效，请重新登录。",
    UNAUTHENTICATED: "登录已失效，请重新登录。",
    USER_ACCOUNT_RESTRICTED: "账号已停用，请联系管理员；公共穿衣内容仍可浏览。",
    RATE_LIMITED: "操作过于频繁，请稍后再试。",
    WECHAT_AUTH_UNAVAILABLE: "微信登录暂时不可用，请稍后重试。",
  };
  return {
    error: {
      code,
      details: {},
      message: messages[code] ?? "登录暂时不可用。",
      requestId,
      retryable: code === "RATE_LIMITED" || code === "WECHAT_AUTH_UNAVAILABLE",
    },
  };
}
