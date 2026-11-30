import { afterEach, describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import type { components } from "@five/api-contract";
import { OUTFIT_PREFERENCE_CONFIRMATION_VERSION } from "@five/api-contract/user-account";
import type { WechatAuthRequest } from "../../lib/wechat-auth";

type Schema = components["schemas"];
type Screen = {
  data: {
    audience: string | null;
    dirty: boolean;
    needsOutfitConfirmation: boolean;
    message: string;
    options: Array<{ audience: string; label: string }>;
  };
  setData: (data: Record<string, unknown>) => void;
  onLoad: (query: Record<string, string>) => void;
  onShow: () => void;
  load: () => Promise<void>;
  changeNickname: (event: { detail: { value: string } }) => void;
  changeAudience: (event: { currentTarget: { dataset: { audience: string } } }) => void;
  save: (event?: { detail: { value: { nickname: string } } }) => Promise<void>;
};

afterEach(() => {
  vi.unstubAllGlobals();
  vi.resetModules();
  vi.doUnmock("../../lib/wechat-auth-wx");
});

async function harness(
  query: Record<string, string> = {},
  preferences: Schema["UserPreferences"] = { audience: "all", scenes: ["commute"] },
  persistConfirmation = true,
) {
  let page!: Screen;
  const profile: Schema["UserProfile"] = {
    id: "11111111-1111-4111-8111-111111111111",
    revision: 3,
    nickname: "原称呼",
    avatarDataUrl: null,
    preferences,
    status: "active",
    createdAt: "2026-09-17T08:00:00Z",
    lastLoginAt: "2026-09-17T08:00:00Z",
    deletionRequestedAt: null,
  };
  const request = vi.fn(async ({ method, data }: WechatAuthRequest) => {
    if (method === "PUT") {
      const update = data as Schema["UserProfileUpdate"];
      profile.revision++;
      profile.nickname = update.nickname;
      if (update.preferences)
        profile.preferences = {
          ...profile.preferences,
          ...update.preferences,
          ...(persistConfirmation ? {} : { audienceConfirmationVersion: undefined }),
        };
    }
    return {
      status: 200,
      data: {
        profile: structuredClone(profile),
        audienceOptions: [
          { audience: "all", enabled: false, message: "" },
          { audience: "women", enabled: true, message: "" },
          { audience: "men", enabled: true, message: "" },
        ],
      },
    };
  });
  const state = { phase: "authenticated", message: "" };
  vi.doMock("../../lib/wechat-auth-wx", () => ({
    getWechatAuthSession: () => ({
      state,
      restore: async () => {},
      subscribe: (listener: (value: typeof state) => void) => {
        listener(state);
        return () => {};
      },
      authorizedRequest: request,
    }),
  }));
  const navigateBack = vi.fn();
  vi.stubGlobal("wx", { navigateBack, reLaunch: vi.fn(), setNavigationBarTitle: vi.fn() });
  vi.stubGlobal("Page", (screen: Screen) => {
    page = screen;
    page.setData = (data) => Object.assign(page.data, data);
  });
  await import("./index");
  page.onLoad(query);
  page.onShow();
  await Promise.resolve();
  await page.load();
  return { page, request, navigateBack };
}

describe("个人资料与穿搭偏好", () => {
  it("偏好按钮直接处理点击，昵称表单仍能提交输入框的最终值", () => {
    const template = readFileSync(new URL("./index.wxml", import.meta.url), "utf8");
    const buttons = template.match(/<button\b[^>]*\bid="profile-save"[^>]*>/gu) ?? [];
    expect(buttons.filter((button) => button.includes('bindtap="save"'))).toHaveLength(1);
    expect(buttons.filter((button) => button.includes('form-type="submit"'))).toHaveLength(1);
    expect(buttons).toHaveLength(2);
  });

  it("保存确认后的昵称时不写入频道偏好", async () => {
    const { page, request } = await harness();
    page.changeNickname({ detail: { value: "输入中的昵称" } });
    await page.save({ detail: { value: { nickname: "确认后的昵称" } } });
    expect(request).toHaveBeenLastCalledWith({
      path: "/api/v1/me/profile",
      method: "PUT",
      data: { revision: 3, nickname: "确认后的昵称" },
      idempotencyKey: expect.any(String),
    });
    expect(page.data.dirty).toBe(false);
  });

  it.each(["outfit-setup", "outfit"])("%s 只保存用户明确选择的频道", async (section) => {
    const { page, request, navigateBack } = await harness({ section });
    expect(page.data.options).toEqual([
      { audience: "women", label: "女装" },
      { audience: "men", label: "男装" },
    ]);
    expect(page.data.audience).toBeNull();
    page.changeAudience({ currentTarget: { dataset: { audience: "all" } } });
    await page.save();
    expect(request.mock.calls.every(([call]) => call.method === "GET")).toBe(true);

    page.changeAudience({ currentTarget: { dataset: { audience: "men" } } });
    await page.save();
    expect(request).toHaveBeenLastCalledWith({
      path: "/api/v1/me/profile",
      method: "PUT",
      data: {
        revision: 3,
        nickname: "原称呼",
        preferences: {
          audience: "men",
          scenes: ["commute"],
          audienceConfirmationVersion: OUTFIT_PREFERENCE_CONFIRMATION_VERSION,
        },
      },
      idempotencyKey: expect.any(String),
    });
    expect(page.data.audience).toBe("men");
    expect(page.data.dirty).toBe(false);
    expect(navigateBack).toHaveBeenCalledTimes(section === "outfit-setup" ? 1 : 0);
  });

  it.each(["outfit-setup", "outfit"])("%s 可直接确认旧账号原来选择的频道", async (section) => {
    const { page, request, navigateBack } = await harness(
      { section },
      { audience: "women", scenes: ["casual"] },
    );
    expect(page.data).toMatchObject({
      audience: "women",
      dirty: false,
      needsOutfitConfirmation: true,
    });
    await page.save();
    expect(request).toHaveBeenLastCalledWith(
      expect.objectContaining({
        method: "PUT",
        data: {
          revision: 3,
          nickname: "原称呼",
          preferences: {
            audience: "women",
            scenes: ["casual"],
            audienceConfirmationVersion: OUTFIT_PREFERENCE_CONFIRMATION_VERSION,
          },
        },
      }),
    );
    expect(page.data.needsOutfitConfirmation).toBe(false);
    expect(navigateBack).toHaveBeenCalledTimes(section === "outfit-setup" ? 1 : 0);
  });

  it("保存回执缺少确认版本时保留引导供用户重试", async () => {
    const { page, navigateBack } = await harness(
      { section: "outfit-setup" },
      { audience: "men", scenes: [] },
      false,
    );
    await page.save();
    expect(page.data.needsOutfitConfirmation).toBe(true);
    expect(page.data.message).toContain("还未确认");
    expect(navigateBack).not.toHaveBeenCalled();
  });

  it.each([
    ["women", "men"],
    ["men", "women"],
  ] as const)("从 %s 分享进入设置并保存 %s 后，当天和后续日期跟随账号", async (before, after) => {
    const { page } = await harness(
      {
        section: "outfit",
        fortuneDate: "2026-11-30",
        expectedContentVersion: "v1",
        audience: before,
      },
      { audience: before, scenes: [], audienceConfirmationVersion: 1 },
    );
    page.changeAudience({ currentTarget: { dataset: { audience: after } } });
    await page.save();
    expect(page.data.audience).toBe(after);
    expect(wx.reLaunch).toHaveBeenCalledWith(
      expect.objectContaining({
        url: "/pages/today/index?fortuneDate=2026-11-30&expectedContentVersion=v1",
      }),
    );
  });

  it("从男装链接可以直接应用账号已经保存的女装", async () => {
    const { page } = await harness(
      { section: "outfit", fortuneDate: "2026-11-30", audience: "men" },
      { audience: "women", scenes: [], audienceConfirmationVersion: 1 },
    );
    expect(page.data.dirty).toBe(false);
    await page.save();
    expect(wx.reLaunch).toHaveBeenCalledWith(
      expect.objectContaining({
        url: "/pages/today/index?fortuneDate=2026-11-30",
      }),
    );
  });
});
