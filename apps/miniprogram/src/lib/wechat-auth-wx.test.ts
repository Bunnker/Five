import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

type Request = {
  url: string;
  method: string;
  header: Record<string, string>;
  data?: unknown;
  success: (response: { statusCode: number; data?: unknown }) => void;
};
const accessToken = "w".repeat(43);
const expiresAt = "2026-09-18T04:00:00Z";
const identity = { expiresAt, user: { id: "wx-user" } };

beforeEach(() => {
  vi.resetModules();
  vi.spyOn(Date, "now").mockReturnValue(Date.parse("2026-09-11T04:00:00Z"));
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  vi.doUnmock("../config");
});

describe("微信登录原生适配器", () => {
  it("只在登录动作调用wx.login，code只进POST正文、token只进受控存储与Bearer头", async () => {
    vi.doMock("../config", () => ({ apiOrigin: "https://api.five.test" }));
    const request = vi.fn((input: Request) => {
      input.success(
        input.method === "POST"
          ? { statusCode: 200, data: { ...identity, accessToken, tokenType: "Bearer" } }
          : input.method === "DELETE"
            ? { statusCode: 204 }
            : { statusCode: 200, data: identity },
      );
    });
    const login = vi.fn((input: { success: (response: { code: string }) => void }) =>
      input.success({ code: "one-time-code" }),
    );
    const write = vi.fn(),
      clear = vi.fn();
    vi.stubGlobal("wx", {
      getStorageSync: () => null,
      setStorageSync: write,
      removeStorageSync: clear,
      login,
      request,
    });
    const { getWechatAuthSession } = await import("./wechat-auth-wx");
    const session = getWechatAuthSession();
    expect(getWechatAuthSession()).toBe(session);
    await session.restore();
    expect(login).not.toHaveBeenCalled();
    expect(request).not.toHaveBeenCalled();
    await session.login();
    const post = request.mock.calls[0]?.[0];
    expect(post).toMatchObject({
      url: "https://api.five.test/api/v1/auth/wechat/sessions",
      method: "POST",
      data: { code: "one-time-code" },
      header: { "Content-Type": "application/json" },
    });
    expect(post?.header).not.toHaveProperty("Authorization");
    expect(write).toHaveBeenCalledWith("five.wechat-session.v1", { accessToken, expiresAt });
    await session.restore();
    // Login already verified the newly issued token; returning to the page
    // immediately must not spend another authentication request.
    expect(request).toHaveBeenCalledOnce();
    await session.logout();
    expect(request.mock.calls[1]?.[0]).toMatchObject({
      method: "DELETE",
      header: { Authorization: `Bearer ${accessToken}`, "Content-Type": "text/plain" },
    });
    expect(request.mock.calls[1]?.[0]).not.toHaveProperty("data");
    expect(clear).toHaveBeenCalledWith("five.wechat-session.v1");
  });

  it("没有配置接口时不触发微信或请求", async () => {
    vi.doMock("../config", () => ({ apiOrigin: "" }));
    const login = vi.fn(),
      request = vi.fn();
    vi.stubGlobal("wx", { login, request });
    const { getWechatAuthSession } = await import("./wechat-auth-wx");
    const session = getWechatAuthSession();
    await session.restore();
    await session.login();
    expect(session.state.phase).toBe("unavailable");
    expect(login).not.toHaveBeenCalled();
    expect(request).not.toHaveBeenCalled();
  });
  it("独立打包的页面从同一个 App 取得会话对象", async () => {
    vi.doMock("../config", () => ({ apiOrigin: "https://api.five.test" }));
    const app = { globalData: {} };
    vi.stubGlobal("getApp", () => app);
    const first = await import("./wechat-auth-wx");
    const session = first.getWechatAuthSession();
    vi.resetModules();
    const otherPage = await import("./wechat-auth-wx");
    expect(otherPage.getWechatAuthSession()).toBe(session);
  });
});
