import type { components } from "@five/api-contract";
import { isUserResponse, type UserResponseName } from "@five/api-contract/user-account";
import type { WechatAuthSession, WechatAuthRequest } from "./wechat-auth";
type Name = UserResponseName;
type S = components["schemas"];
export const userOperationKey = () => `user-${Date.now()}-${Math.random().toString(36).slice(2)}`;
export class UserAccountApi {
  constructor(private readonly auth: WechatAuthSession) {}
  private async request<N extends Name>(
    path: `/api/v1/me/${string}`,
    schema: N,
    method: WechatAuthRequest["method"] = "GET",
    data?: WechatAuthRequest["data"],
    key?: string,
  ): Promise<S[N]> {
    const result = await this.auth.authorizedRequest({
      path,
      method,
      ...(data === undefined ? {} : { data }),
      ...(key ? { idempotencyKey: key } : {}),
    });
    if (result.status !== 200) {
      const body = result.data;
      const message =
        body &&
        typeof body === "object" &&
        "error" in body &&
        body.error &&
        typeof body.error === "object" &&
        "message" in body.error
          ? String(body.error.message)
          : result.status === 401
            ? "请先微信登录。"
            : "暂时无法完成操作，请重试。";
      throw new Error(message);
    }
    if (!isUserResponse(schema, result.data)) throw new Error("返回信息不完整，请稍后重试。");
    return result.data;
  }
  profile() {
    return this.request("/api/v1/me/profile", "UserProfileResponse");
  }
  save(body: S["UserProfileUpdate"], key: string) {
    return this.request("/api/v1/me/profile", "UserProfileResponse", "PUT", body, key);
  }
  account(body: S["UserAccountRequest"], key: string) {
    return this.request("/api/v1/me/account-requests", "UserProfileResponse", "POST", body, key);
  }
  recommendations(date: string) {
    return this.request(
      `/api/v1/me/recommendations/${encodeURIComponent(date)}`,
      "UserRecommendation",
    );
  }
  feedback(offset = 0) {
    return this.request(`/api/v1/me/feedback?offset=${offset}`, "UserFeedbackList");
  }
  submitFeedback(body: S["UserFeedbackCreate"], key: string) {
    return this.request("/api/v1/me/feedback", "UserFeedback", "POST", body, key);
  }
}
