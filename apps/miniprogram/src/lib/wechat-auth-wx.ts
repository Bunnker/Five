import { apiOrigin } from "../config";
import { getAppState } from "./app-state";
import { WechatAuthSession } from "./wechat-auth";

const STORAGE_KEY = "five.wechat-session.v1";
export function getWechatAuthSession(): WechatAuthSession {
  const state = getAppState();
  state.auth ??= new WechatAuthSession({
    configured: /^https?:\/\/[^/?#]+\/?$/u.test(apiOrigin),
    now: () => Date.now(),
    read: () => wx.getStorageSync(STORAGE_KEY),
    write: (session) => wx.setStorageSync(STORAGE_KEY, session),
    clear: () => wx.removeStorageSync(STORAGE_KEY),
    login: () =>
      new Promise((resolve, reject) => {
        wx.login({
          timeout: 8_000,
          success: (response) => resolve(response.code),
          fail: () => reject(new Error("微信登录不可用")),
        });
      }),
    request: (request) =>
      new Promise((resolve, reject) => {
        wx.request({
          url: `${apiOrigin.replace(/\/$/u, "")}${request.path}`,
          method: request.method,
          timeout: 8_000,
          header: {
            // wx.request defaults to JSON; bodyless DELETE must not invoke an empty JSON parser.
            "Content-Type": request.data ? "application/json" : "text/plain",
            Accept: "application/json",
            ...(request.idempotencyKey ? { "Idempotency-Key": request.idempotencyKey } : {}),
            ...(request.accessToken ? { Authorization: `Bearer ${request.accessToken}` } : {}),
          },
          ...(request.data ? { data: request.data } : {}),
          success: (response) => resolve({ status: response.statusCode, data: response.data }),
          fail: () => reject(new Error("登录服务网络不可用")),
        });
      }),
  });
  return state.auth;
}
