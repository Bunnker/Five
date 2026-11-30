import type { components } from "@five/api-contract";
import type { WechatAuthSession, WechatAuthResponse } from "./wechat-auth";
export type Favorite = components["schemas"]["OutfitFavorite"];
export type FavoriteList = components["schemas"]["OutfitFavoriteList"];
const record = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);
function check(response: WechatAuthResponse): unknown {
  if (response.status === 401) throw new Error("请先微信登录，再查看或保存收藏。");
  if (response.status < 200 || response.status >= 300) {
    const data = response.data;
    throw new Error(
      record(data) && record(data.error) && typeof data.error.message === "string"
        ? data.error.message
        : "收藏暂时不可用，请重试。",
    );
  }
  return response.data;
}
export function favoritePath(date: string, lookId: string): `/api/v1/me/favorites${string}` {
  return `/api/v1/me/favorites/${encodeURIComponent(date)}/${encodeURIComponent(lookId)}`;
}
export class FavoritesApi {
  constructor(private readonly auth: WechatAuthSession) {}
  async list(offset = 0): Promise<FavoriteList> {
    const data = check(
      await this.auth.authorizedRequest({
        method: "GET",
        path: `/api/v1/me/favorites?offset=${offset}`,
      }),
    );
    if (
      !record(data) ||
      !Array.isArray(data.items) ||
      data.items.length > 20 ||
      !Number.isInteger(data.total) ||
      !(data.nextOffset === null || Number.isInteger(data.nextOffset))
    )
      throw new Error("收藏数据暂时不可用。");
    for (const item of data.items) {
      if (
        !record(item) ||
        ![item.fortuneDate, item.lookId, item.contentVersion, item.savedAt].every(
          (v) => typeof v === "string",
        ) ||
        (item.audience !== undefined &&
          item.audience !== "all" &&
          item.audience !== "women" &&
          item.audience !== "men") ||
        !(
          item.preview === null ||
          (record(item.preview) &&
            [item.preview.title, item.preview.imageUrl, item.preview.aiLabel].every(
              (v) => typeof v === "string",
            ))
        )
      )
        throw new Error("收藏数据暂时不可用。");
    }
    return data as FavoriteList;
  }
  async state(date: string, lookId: string, version: string): Promise<boolean> {
    const data = check(
      await this.auth.authorizedRequest({ method: "GET", path: favoritePath(date, lookId) }),
    );
    if (!record(data) || typeof data.saved !== "boolean") throw new Error("收藏状态暂时不可用。");
    return data.saved && data.contentVersion === version;
  }
  async save(date: string, lookId: string, version: string) {
    check(
      await this.auth.authorizedRequest({
        method: "PUT",
        path: favoritePath(date, lookId),
        data: { contentVersion: version },
      }),
    );
  }
  async remove(date: string, lookId: string) {
    check(
      await this.auth.authorizedRequest({ method: "DELETE", path: favoritePath(date, lookId) }),
    );
  }
}
