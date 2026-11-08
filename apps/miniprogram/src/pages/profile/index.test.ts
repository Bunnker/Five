import { afterEach, describe, expect, it, vi } from "vitest";
type Screen = {
  data: { dirty: boolean; nickname: string };
  setData: (d: Record<string, unknown>) => void;
  onLoad: (q: Record<string, string>) => void;
  onShow: () => void;
  load: () => Promise<void>;
  save: (e: WechatMiniprogram.CustomEvent<{ value: { nickname: string } }>) => Promise<void>;
};
afterEach(() => {
  vi.unstubAllGlobals();
  vi.resetModules();
  vi.doUnmock("../../lib/wechat-auth-wx");
  vi.doUnmock("../../lib/user-account");
});
describe("Profile form submission", () => {
  it("uses the confirmed nickname field and preserves preferences in the existing contract", async () => {
    let page!: Screen;
    const p = {
      revision: 3,
      nickname: "原称呼",
      avatarDataUrl: null,
      preferences: { audience: "all", scenes: ["commute"] },
    };
    const profile = vi.fn().mockResolvedValue({ profile: p, audienceOptions: [] }),
      save = vi.fn().mockResolvedValue({});
    vi.doMock("../../lib/wechat-auth-wx", () => ({
      getWechatAuthSession: () => ({
        state: { phase: "authenticated" },
        restore: async () => {},
        subscribe: (f: (v: unknown) => void) => {
          f({ phase: "authenticated" });
          return () => {};
        },
      }),
    }));
    vi.doMock("../../lib/user-account", () => ({
      userOperationKey: () => "profile-key",
      UserAccountApi: class {
        profile = profile;
        save = save;
      },
    }));
    vi.stubGlobal("wx", { disableAlertBeforeUnload: vi.fn() });
    vi.stubGlobal("Page", (x: Screen) => {
      page = x;
      page.setData = (d) => Object.assign(page.data, d);
    });
    await import("./index");
    page.onLoad({});
    page.onShow();
    await Promise.resolve();
    await page.load();
    await page.save({
      detail: { value: { nickname: "确认后的昵称" } },
    } as WechatMiniprogram.CustomEvent<{ value: { nickname: string } }>);
    expect(save).toHaveBeenCalledWith(
      {
        revision: 3,
        nickname: "确认后的昵称",
        preferences: { audience: "all", scenes: ["commute"] },
      },
      "profile-key",
    );
    expect(page.data.dirty).toBe(false);
  });
});
