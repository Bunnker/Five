import { afterEach, describe, expect, it, vi } from "vitest";
import { dailyContentFixture } from "../../../web/src/test-fixtures/daily-content";
import { loadContent, type ContentView } from "./content";
vi.mock("../config", () => ({ apiOrigin: "https://api.five.test" }));
import { NativePosterShare } from "./native-poster-share";

async function view() {
  const content = dailyContentFixture();
  const result = await loadContent(
    { fortuneDate: content.fortuneDate },
    async () => ({
      status: 200,
      data: {
        content,
        requestedFortuneDate: content.fortuneDate,
        resolution: { servedContentVersion: content.versions.contentVersion },
      },
      headers: { "cache-control": "public, max-age=0, s-maxage=60, must-revalidate" },
      elapsedMs: 0,
    }),
    "https://api.five.test",
  );
  if (!result.ok) throw new Error(result.message);
  return result.view;
}
afterEach(() => vi.unstubAllGlobals());
describe("微信原生海报分享", () => {
  it("requests a public fortune poster and enters the same date's fortune section", async () => {
    const menu = vi.fn();
    vi.stubGlobal("wx", { showShareImageMenu: menu, showToast: vi.fn(), canIUse: () => true });
    const current = { ...(await view()), audience: "men" as const };
    const download = vi.fn().mockResolvedValue("wxfile://fortune.png");
    await new NativePosterShare(vi.fn(), download).open(
      { view: current, refresh: async () => {} },
      () => true,
      current.looks[0]?.lookId,
      "fortune",
    );
    expect(download.mock.calls[0]![0]).toContain("?kind=fortune");
    expect(download.mock.calls[0]![0]).not.toContain("audience");
    const path = menu.mock.calls[0]![0].entrancePath;
    expect(path).toContain(`fortuneDate=${current.date}`);
    expect(path).toContain("homeSection=fortune");
    expect(path).not.toContain("lookId");
  });
  it("requests the men's poster and refuses its late result after a same-version channel switch", async () => {
    const menu = vi.fn();
    vi.stubGlobal("wx", { showShareImageMenu: menu, showToast: vi.fn() });
    let finish!: (path: string) => void;
    const download = vi.fn(
      (url: string) =>
        new Promise<string>((resolve) => {
          expect(url).toContain("audience=men");
          finish = resolve;
        }),
    );
    const session = {
      view: { ...(await view()), audience: "men" as "men" | "women" },
      refresh: async () => {},
    };
    const task = new NativePosterShare(vi.fn(), download).open(session, () => true);
    await Promise.resolve();
    expect(download.mock.calls[0]![0]).toContain("audience=men");
    session.view = { ...session.view, audience: "women" };
    finish("old-men.png");
    await task;
    expect(menu).not.toHaveBeenCalled();
  });
  it("直接调系统图片分享菜单，所选日期和穿搭保留入口；成功不当成发送回执", async () => {
    const current = await view(),
      menu = vi.fn(),
      toast = vi.fn(),
      busy = vi.fn();
    vi.stubGlobal("wx", { showShareImageMenu: menu, showToast: toast, canIUse: () => true });
    const session = { view: current, refresh: vi.fn().mockResolvedValue(undefined) };
    const download = vi.fn().mockResolvedValue("wxfile://poster.png");
    await new NativePosterShare(busy, download).open(session, () => true, current.looks[0]?.lookId);
    expect(session.refresh).toHaveBeenCalledWith(true);
    expect(menu).toHaveBeenCalledWith(
      expect.objectContaining({
        path: "wxfile://poster.png",
        needShowEntrance: true,
        entrancePath: expect.stringContaining(
          `fortuneDate=${current.date}&expectedContentVersion=`,
        ),
      }),
    );
    expect(menu.mock.calls[0]![0].entrancePath).toContain("lookId=");
    menu.mock.calls[0]![0].fail({ errMsg: "showShareImageMenu:fail cancel" });
    expect(toast).not.toHaveBeenCalled();
    expect(busy).toHaveBeenLastCalledWith(false);
  });
  it("低版本退回微信原生图片预览，不仿造渠道页面", async () => {
    const preview = vi.fn(),
      toast = vi.fn();
    vi.stubGlobal("wx", { previewImage: preview, showToast: toast });
    await new NativePosterShare(vi.fn(), async () => "wxfile://poster.png").open(
      { view: await view(), refresh: async () => {} },
      () => true,
    );
    expect(preview).toHaveBeenCalledWith({
      current: "wxfile://poster.png",
      urls: ["wxfile://poster.png"],
    });
    expect(toast).toHaveBeenCalledWith(expect.objectContaining({ title: "长按图片保存或分享" }));
  });
  it("等待期间离开或切换内容版本，晚到图片不打开原生菜单", async () => {
    const menu = vi.fn();
    vi.stubGlobal("wx", { showShareImageMenu: menu, showToast: vi.fn() });
    let resolve!: (path: string) => void;
    const download = () =>
      new Promise<string>((r) => {
        resolve = r;
      });
    const session: { view: ContentView | null; refresh: () => Promise<void> } = {
      view: await view(),
      refresh: async () => {},
    };
    const share = new NativePosterShare(vi.fn(), download);
    const first = share.open(session, () => true);
    await Promise.resolve();
    share.cancel();
    resolve("old.png");
    await first;
    const second = share.open(session, () => true);
    await Promise.resolve();
    session.view = { ...session.view!, version: "replacement" };
    resolve("old.png");
    await second;
    expect(menu).not.toHaveBeenCalled();
  });
  it("未就绪或撤回不显示假海报，也不调用微信菜单", async () => {
    const menu = vi.fn(),
      toast = vi.fn();
    vi.stubGlobal("wx", { showShareImageMenu: menu, showToast: toast });
    const session: { view: ContentView | null; refresh: () => Promise<void> } = {
      view: await view(),
      refresh: async () => {},
    };
    await new NativePosterShare(vi.fn(), async () => "").open(session, () => true);
    expect(toast).toHaveBeenCalledWith(
      expect.objectContaining({ title: "海报暂未准备好，请稍后重试" }),
    );
    session.refresh = async () => {
      session.view = null;
    };
    const download = vi.fn();
    await new NativePosterShare(vi.fn(), download).open(session, () => true);
    expect(download).not.toHaveBeenCalled();
    expect(menu).not.toHaveBeenCalled();
  });
});
