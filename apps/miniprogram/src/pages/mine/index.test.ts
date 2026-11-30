import { afterEach, describe, expect, it, vi } from "vitest";
type Screen = {
  data: { items: unknown[]; total: number; loading: boolean; phase: string };
  setData: (data: Record<string, unknown>) => void;
  onLoad: () => void;
  onShow: () => void;
  onHide: () => void;
};
afterEach(() => {
  vi.unstubAllGlobals();
  vi.resetModules();
  vi.doUnmock("../../lib/wechat-auth-wx");
  vi.doUnmock("../../lib/favorites");
  vi.doUnmock("../../config");
});
describe("Personal page private data lifecycle", () => {
  it("does not restore a hidden page from a late collection response", async () => {
    let page!: Screen, finish!: (value: unknown) => void;
    const pending = new Promise((resolve) => {
      finish = resolve;
    });
    vi.doMock("../../config", () => ({
      apiOrigin: "https://api.five.test",
      healingTabVisible: false,
    }));
    vi.doMock("../../lib/wechat-auth-wx", () => ({
      getWechatAuthSession: () => ({
        state: { phase: "authenticated" },
        restore: async () => {},
        subscribe: (listener: (s: unknown) => void) => {
          listener({ phase: "authenticated", message: "" });
          return () => {};
        },
      }),
    }));
    vi.doMock("../../lib/favorites", () => ({
      FavoritesApi: class {
        list() {
          return pending;
        }
      },
    }));
    vi.stubGlobal("Page", (definition: Screen) => {
      page = definition;
      page.setData = (data) => Object.assign(page.data, data);
    });
    await import("./index");
    page.onLoad();
    page.onShow();
    await Promise.resolve();
    expect(page.data.loading).toBe(true);
    page.onHide();
    finish({
      items: [
        {
          fortuneDate: "2026-08-09",
          lookId: "private",
          contentVersion: "v",
          savedAt: "2026-09-11T00:00:00Z",
          preview: null,
        },
      ],
      total: 1,
      nextOffset: null,
    });
    await Promise.resolve();
    await Promise.resolve();
    expect(page.data.items).toEqual([]);
    expect(page.data.total).toBe(0);
  });
});
