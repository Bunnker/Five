import { afterEach, describe, expect, it, vi } from "vitest";
import type { FavoriteList } from "./favorites";
import { OUTFIT_PREFERENCE_CONFIRMATION_VERSION } from "@five/api-contract/user-account";
import { dailyContentFixture } from "../../../web/src/test-fixtures/daily-content";
import { loadContent, normalizeEntry, sharePath } from "./content";
type Screen = {
  data: {
    items: unknown[];
    recentItems: unknown[];
    total: number;
    nickname: string;
    profileMessage: string;
  };
  setData: (data: Record<string, unknown>) => void;
  onLoad: (q: Record<string, string>) => void;
  onShow: () => void;
  onHide: () => void;
  load: () => Promise<void>;
  login: () => Promise<void>;
  navigate: (e: WechatMiniprogram.TouchEvent) => void;
  showAll: () => void;
  healing: () => void;
  open: (e: WechatMiniprogram.TouchEvent) => void;
};
afterEach(() => {
  vi.unstubAllGlobals();
  vi.resetModules();
  vi.doUnmock("../config");
  vi.doUnmock("./wechat-auth-wx");
  vi.doUnmock("./favorites");
  vi.doUnmock("./user-account");
});
async function harness(
  fullList = false,
  profileFails = false,
  anonymous = false,
  favoriteItems?: FavoriteList["items"],
  audience: "all" | "women" | "men" = "women",
  confirmed = audience !== "all",
) {
  let page!: Screen;
  const rows: FavoriteList = {
    items:
      favoriteItems ??
      [1, 2, 3].map((i) => ({
        fortuneDate: "2026-09-17",
        lookId: "look-" + i,
        contentVersion: "v1",
        savedAt: "2026-09-21T00:00:00Z",
        preview: { title: "look " + i, imageUrl: "/image-" + i, aiLabel: "AI示意" },
      })),
    total: 3,
    nextOffset: null,
  };
  const list = vi.fn().mockResolvedValue(rows);
  const accountId = "11111111-1111-4111-8111-111111111111";
  const profile = vi.fn().mockImplementation(async () => {
    if (profileFails) throw new Error("offline");
    return {
      profile: {
        id: accountId,
        nickname: "测试昵称",
        avatarDataUrl: null,
        preferences: {
          audience,
          ...(confirmed
            ? { audienceConfirmationVersion: OUTFIT_PREFERENCE_CONFIRMATION_VERSION }
            : {}),
        },
      },
    };
  });
  vi.doMock("../config", () => ({ apiOrigin: "https://api.test", healingTabVisible: false }));
  const state = { phase: anonymous ? "anonymous" : "authenticated", message: "" };
  let notify: (value: typeof state) => void = () => {};
  const login = vi.fn(async () => {
    state.phase = "authenticated";
    notify(state);
  });
  vi.doMock("./wechat-auth-wx", () => ({
    getWechatAuthSession: () => ({
      get accountId() {
        return state.phase === "authenticated" ? accountId : undefined;
      },
      state,
      login,
      restore: async () => {},
      subscribe: (f: typeof notify) => {
        notify = f;
        f(state);
        return () => {
          notify = () => {};
        };
      },
    }),
  }));
  vi.doMock("./favorites", () => ({
    FavoritesApi: class {
      list = list;
    },
  }));
  vi.doMock("./user-account", () => ({
    UserAccountApi: class {
      profile = profile;
    },
  }));
  const navigateTo = vi.fn();
  const reLaunch = vi.fn();
  vi.stubGlobal("wx", { navigateTo, reLaunch });
  vi.stubGlobal("Page", (p: Screen) => {
    page = p;
    page.setData = (d) => Object.assign(page.data, d);
  });
  const { registerPersonalPage } = await import("./personal-page");
  registerPersonalPage(fullList);
  page.onLoad({ fortuneDate: "2026-09-17", expectedContentVersion: "v1" });
  page.onShow();
  await Promise.resolve();
  await page.load();
  await Promise.resolve();
  return { page, navigateTo, reLaunch, list, profile, login };
}
describe("Mine hub and full favorites share account state", () => {
  it.each([false, true])(
    "男女混合收藏从列表重开到详情和分享保留频道（完整列表：%s）",
    async (fullList) => {
      const women = dailyContentFixture();
      women.audience = "women";
      women.looks[0]!.audience = { code: "adult_women", label: "成年女性" };
      const men = structuredClone(women);
      men.audience = "men";
      men.looks[0]!.lookId = "look-men-primary";
      men.looks[0]!.audience = { code: "adult_men", label: "成年男性" };
      const items: FavoriteList["items"] = [women, men].map((content) => ({
        fortuneDate: content.fortuneDate,
        contentVersion: content.versions.contentVersion,
        lookId: content.looks[0]!.lookId,
        audience: content.audience,
        savedAt: "2026-09-21T00:00:00Z",
        preview: { title: content.looks[0]!.title, imageUrl: "/image", aiLabel: "AI示意" },
      }));
      const h = await harness(fullList, false, false, items);
      for (const item of items) {
        h.page.open({
          currentTarget: { dataset: { key: JSON.stringify([item.fortuneDate, item.lookId]) } },
        } as WechatMiniprogram.TouchEvent);
        const url = new URL(h.navigateTo.mock.lastCall![0].url, "https://local.test");
        expect(url.pathname).toBe("/pages/look/index");
        expect(url.searchParams.get("audience")).toBe(item.audience);
        const entry = normalizeEntry(Object.fromEntries(url.searchParams))!;
        const send = vi.fn(async (path: string) => ({
          status: 200,
          headers: { "Cache-Control": "public, max-age=0, s-maxage=60, must-revalidate" },
          elapsedMs: 1,
          data: {
            content: path.includes("audience=men") ? men : women,
            requestedFortuneDate: item.fortuneDate,
            resolution: { servedContentVersion: item.contentVersion, versionChanged: false },
          },
        }));
        const loaded = await loadContent(entry, send, "https://api.test");
        expect(send).toHaveBeenCalledWith(expect.stringContaining(`audience=${item.audience}`));
        expect(loaded.ok).toBe(true);
        if (!loaded.ok) throw new Error(loaded.message);
        expect(loaded.view.selectedLook?.lookId).toBe(item.lookId);
        expect(sharePath(loaded.view, item.lookId)).toContain(`audience=${item.audience}`);
        expect(sharePath(loaded.view, item.lookId)).toContain(`lookId=${item.lookId}`);
      }
    },
  );
  it("省略频道的旧收藏响应仍按原日期、版本和方案重开", async () => {
    const h = await harness(true);
    h.page.open({
      currentTarget: { dataset: { key: JSON.stringify(["2026-09-17", "look-1"]) } },
    } as WechatMiniprogram.TouchEvent);
    expect(h.navigateTo).toHaveBeenCalledWith({
      url: "/pages/look/index?fortuneDate=2026-09-17&lookId=look-1&expectedContentVersion=v1",
    });
  });
  it("从我的进入疗愈时保留日期上下文且无需登录", async () => {
    const h = await harness(false, false, true);
    h.page.healing();
    expect(h.reLaunch).toHaveBeenCalledWith({
      url: "/pages/today/index?fortuneDate=2026-09-17&expectedContentVersion=v1&section=healing",
    });
    expect(h.login).not.toHaveBeenCalled();
  });
  it("进入我的仍不自动登录，主动登录后不强制跳转资料页", async () => {
    const h = await harness(false, false, true);
    expect(h.login).not.toHaveBeenCalled();
    expect(h.profile).not.toHaveBeenCalled();
    expect(h.list).not.toHaveBeenCalled();
    expect(h.navigateTo).not.toHaveBeenCalled();
    await h.page.login();
    expect(h.login).toHaveBeenCalledOnce();
    expect(h.list).toHaveBeenCalled();
    expect(h.navigateTo).not.toHaveBeenCalled();
  });
  it("主动登录后引导尚未设置的账号选择穿搭偏好", async () => {
    const h = await harness(false, false, true, undefined, "all");
    expect(h.navigateTo).not.toHaveBeenCalled();
    await h.page.login();
    expect(h.navigateTo).toHaveBeenCalledWith(
      expect.objectContaining({
        url: "/pages/profile/index?fortuneDate=2026-09-17&expectedContentVersion=v1&section=outfit-setup",
      }),
    );
  });
  it("我的恢复旧已选账号时仍提示确认，返回不重复打开", async () => {
    const h = await harness(false, false, false, undefined, "men", false);
    expect(h.navigateTo).toHaveBeenCalledWith(
      expect.objectContaining({ url: expect.stringContaining("section=outfit-setup") }),
    );
    h.page.onHide();
    h.page.onShow();
    await Promise.resolve();
    await h.page.load();
    expect(h.navigateTo).toHaveBeenCalledTimes(1);
    expect(h.login).not.toHaveBeenCalled();
  });
  it("shows only two previews on the hub and all rows on the full list", async () => {
    const h = await harness();
    expect(h.page.data.recentItems).toHaveLength(2);
    expect(h.page.data.items).toHaveLength(0);
    expect(h.page.data.total).toBe(3);
    h.page.showAll();
    expect(h.navigateTo).toHaveBeenCalledWith({
      url: "/pages/favorites/index?fortuneDate=2026-09-17&expectedContentVersion=v1",
    });
  });
  it("full favorites reads the full list without depending on profile requests", async () => {
    const h = await harness(true);
    expect(h.page.data.items).toHaveLength(3);
    expect(h.page.data.recentItems).toHaveLength(0);
    expect(h.profile).not.toHaveBeenCalled();
  });
  it("keeps favorites visible if only profile loading fails", async () => {
    const h = await harness(false, true);
    expect(h.page.data.recentItems).toHaveLength(2);
    expect(h.page.data.profileMessage).toContain("未能读取");
    h.page.onHide();
    expect(h.page.data.recentItems).toEqual([]);
    expect(h.page.data.nickname).toBe("");
  });
});
