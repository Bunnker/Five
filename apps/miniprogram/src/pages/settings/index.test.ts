import { afterEach, describe, expect, it, vi } from "vitest";
type Screen = {
  data: {
    phase: string;
    working: boolean;
    ready: boolean;
    deletionRequested: boolean;
    reason: string;
    outfitPreferenceLabel: string;
  };
  setData: (d: Record<string, unknown>) => void;
  onLoad: (q: Record<string, string>) => void;
  onShow: () => void;
  onHide: () => void;
  load: () => Promise<void>;
  deletion: () => void;
  logout: () => Promise<void>;
  outfitPreference: () => void;
};
afterEach(() => {
  vi.unstubAllGlobals();
  vi.resetModules();
  vi.doUnmock("../../lib/wechat-auth-wx");
  vi.doUnmock("../../lib/user-account");
});
async function harness() {
  let page!: Screen;
  let listener: (v: unknown) => void = () => {};
  let confirmation: (v: { confirm: boolean }) => void = () => {};
  const auth = {
    state: { phase: "authenticated", message: "" },
    restore: async () => {},
    subscribe: (f: (v: unknown) => void) => {
      listener = f;
      f(auth.state);
      return () => {};
    },
    logout: async () => {
      auth.state.phase = "anonymous";
      listener(auth.state);
    },
  };
  const profile = vi.fn().mockResolvedValue({
      profile: { revision: 4, deletionRequestedAt: null, preferences: { audience: "all" } },
    }),
    account = vi.fn().mockResolvedValue({});
  vi.doMock("../../lib/wechat-auth-wx", () => ({ getWechatAuthSession: () => auth }));
  vi.doMock("../../lib/user-account", () => ({
    userOperationKey: () => "test-key",
    UserAccountApi: class {
      profile = profile;
      account = account;
    },
  }));
  const navigateBack = vi.fn();
  const navigateTo = vi.fn();
  vi.stubGlobal("wx", {
    showModal: (o: { success: typeof confirmation }) => {
      confirmation = o.success;
    },
    navigateBack,
    navigateTo,
  });
  vi.stubGlobal("Page", (p: Screen) => {
    page = p;
    page.setData = (d) => Object.assign(page.data, d);
  });
  await import("./index");
  page.onLoad({ fortuneDate: "2026-09-17" });
  page.onShow();
  await Promise.resolve();
  await page.load();
  return {
    page,
    profile,
    account,
    navigateBack,
    navigateTo,
    confirm: () => confirmation({ confirm: true }),
  };
}
describe("Settings uses the real account operations contract", () => {
  it("opens the dedicated preference form and reloads the saved label on return", async () => {
    const h = await harness();
    expect(h.page.data.outfitPreferenceLabel).toBe("未选择");
    h.page.outfitPreference();
    expect(h.navigateTo).toHaveBeenCalledWith({
      url: "/pages/profile/index?fortuneDate=2026-09-17&section=outfit",
    });

    h.page.onHide();
    h.profile.mockResolvedValue({
      profile: { revision: 5, deletionRequestedAt: null, preferences: { audience: "men" } },
    });
    h.page.onShow();
    await vi.waitFor(() => expect(h.page.data.outfitPreferenceLabel).toBe("男装"));
  });
  it("requires explicit confirmation and ignores late confirmations after leaving", async () => {
    const h = await harness();
    h.page.deletion();
    expect(h.account).not.toHaveBeenCalled();
    h.page.onHide();
    h.confirm();
    expect(h.account).not.toHaveBeenCalled();
    expect(h.page.data.ready).toBe(false);
  });
  it("sends current revision and idempotency key for confirmed account request", async () => {
    const h = await harness();
    h.page.deletion();
    h.confirm();
    expect(h.account).toHaveBeenCalledWith(
      { revision: 4, action: "request_deletion", reason: "用户主动申请" },
      "test-key",
    );
  });
  it("does not enable account changes after a status read failure", async () => {
    const h = await harness();
    h.profile.mockRejectedValueOnce(new Error("offline"));
    await h.page.load();
    expect(h.page.data.ready).toBe(false);
  });
  it("real logout clears account display before navigating back", async () => {
    const h = await harness();
    await h.page.logout();
    expect(h.page.data.phase).toBe("anonymous");
    expect(h.page.data.ready).toBe(false);
    expect(h.navigateBack).toHaveBeenCalledOnce();
  });
});
