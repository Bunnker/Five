import type { components } from "./generated";

export type WechatLoginRequest = components["schemas"]["WechatLoginRequest"];
export type WechatLoginResponse = components["schemas"]["WechatLoginResponse"];
export type WechatSession = components["schemas"]["WechatSession"];
export type WechatUser = components["schemas"]["WechatUser"];

function exactObject(value: unknown, keys: readonly string[]): value is Record<string, unknown> {
  return (
    value !== null &&
    typeof value === "object" &&
    !Array.isArray(value) &&
    Object.keys(value).length === keys.length &&
    keys.every((key) => Object.prototype.hasOwnProperty.call(value, key))
  );
}

export function isWechatLoginRequest(value: unknown): value is WechatLoginRequest {
  return (
    exactObject(value, ["code"]) &&
    typeof value.code === "string" &&
    /^[A-Za-z0-9_-]{1,256}$/u.test(value.code)
  );
}

export function isWechatAccessToken(value: unknown): value is string {
  return typeof value === "string" && /^[A-Za-z0-9_-]{43}$/u.test(value);
}

function isWechatUser(value: unknown): value is WechatUser {
  return (
    exactObject(value, ["id"]) &&
    typeof value.id === "string" &&
    value.id.length >= 1 &&
    value.id.length <= 128
  );
}

function isExpiry(value: unknown): value is string {
  return (
    typeof value === "string" &&
    /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})$/u.test(value) &&
    Number.isFinite(Date.parse(value))
  );
}

export function isWechatSession(value: unknown): value is WechatSession {
  return (
    exactObject(value, ["expiresAt", "user"]) &&
    isExpiry(value.expiresAt) &&
    isWechatUser(value.user)
  );
}

export function isWechatLoginResponse(value: unknown): value is WechatLoginResponse {
  return (
    exactObject(value, ["accessToken", "tokenType", "expiresAt", "user"]) &&
    isWechatAccessToken(value.accessToken) &&
    value.tokenType === "Bearer" &&
    isExpiry(value.expiresAt) &&
    isWechatUser(value.user)
  );
}
