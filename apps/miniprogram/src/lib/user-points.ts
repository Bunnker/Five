import type { components } from "@five/api-contract";
import type { WechatAuthSession } from "./wechat-auth";

type Schema = components["schemas"];
export type UserPoints = Schema["UserPoints"];
export type UserPointAward = Schema["UserPointAward"];
export type UserPointKind = Schema["UserPointKind"];

const record = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);
const points = (value: unknown): value is UserPoints | UserPointAward =>
  record(value) &&
  typeof value.balance === "number" &&
  Number.isSafeInteger(value.balance) &&
  value.balance >= 0 &&
  typeof value.dailyEarned === "number" &&
  Number.isSafeInteger(value.dailyEarned) &&
  value.dailyEarned >= 0 &&
  typeof value.dailyLimit === "number" &&
  Number.isSafeInteger(value.dailyLimit) &&
  value.dailyLimit >= 0 &&
  typeof value.date === "string" &&
  /^\d{4}-\d{2}-\d{2}$/u.test(value.date);

export class UserPointsApi {
  constructor(private readonly auth: WechatAuthSession) {}

  private async request<T>(
    path: `/api/v1/me/${string}`,
    method: "GET" | "POST",
    data?: Schema["UserPointEventCreate"],
  ) {
    const response = await this.auth.authorizedRequest({
      path,
      method,
      ...(data === undefined ? {} : { data }),
      ...(method === "POST"
        ? { idempotencyKey: `points-${Date.now()}-${Math.random().toString(36).slice(2)}` }
        : {}),
    });
    if (response.status !== 200) throw new Error("积分服务暂时不可用，请稍后重试。");
    if (!points(response.data)) throw new Error("积分数据暂时不可用，请稍后重试。");
    return response.data as T;
  }

  get() {
    return this.request<UserPoints>("/api/v1/me/points", "GET");
  }

  award(kind: UserPointKind, eventKey: string) {
    return this.auth
      .authorizedRequest({
        path: "/api/v1/me/points/events",
        method: "POST",
        data: { kind },
        idempotencyKey: eventKey,
      })
      .then((response) => {
        if (response.status !== 200 || !points(response.data)) return null;
        return response.data as UserPointAward;
      });
  }
}
