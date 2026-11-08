import { afterEach, describe, expect, it, vi } from "vitest";
import type { FavoriteList } from "./favorites";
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
};
afterEach(() => {
  vi.unstubAllGlobals();
  vi.resetModules();
  vi.doUnmock("../config");
  vi.doUnmock("./wechat-auth-wx");
  vi.doUnmock("./favorites");
  vi.doUnmock("./user-account");
});
async function harness(fullList = false, profileFails = false, anonymous = false) {
  let page!: Screen;
  const rows: FavoriteList = {
    items: [1, 2, 3].map((i) => ({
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
  const profile = vi.fn().mockImplementation(async () => {
    if (profileFails) throw new Error("offline");
    return { profile: { nickname: "测试昵称", avatarDataUrl: null } };
  });
  vi.doMock("../config", () => ({ apiOrigin: "https://api.test" }));
  const state = { phase: anonymous ? "anonymous" : "authenticated", message: "" };
  let notify: (value: typeof state) => void = () => {};
  const login = vi.fn(async () => {
    state.phase = "authenticated";
    notify(state);
  });
  vi.doMock("./wechat-auth-wx", () => ({
    getWechatAuthSession: () => ({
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
