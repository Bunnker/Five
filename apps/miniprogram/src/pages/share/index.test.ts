import { afterEach, describe, expect, it, vi } from "vitest";
import { dailyContentFixture } from "../../../../web/src/test-fixtures/daily-content";
import { type ViewState, type ContentSession } from "../../lib/content";
vi.mock("../../config", () => ({ apiOrigin: "https://api.five.test" }));

type Screen = {
  data: ViewState & {
    poster: string;
    busy: boolean;
    saving: boolean;
    posterMessage: string;
    settings: boolean;
    singlePage: boolean;
  };
  session: ContentSession;
  setData: (patch: Record<string, unknown>) => void;
  onLoad: (options: Record<string, string>) => void;
  onShow: () => void;
  onHide: () => void;
  onUnload: () => void;
  preparePoster: () => Promise<void>;
  savePoster: () => Promise<void>;
  timeline: () => void;
  onShareAppMessage: () => { path: string; imageUrl: string };
  onShareTimeline: () => { query: string };
};
let page: Screen | undefined;
afterEach(() => {
  page?.onUnload();
  page = undefined;
  vi.unstubAllGlobals();
  vi.useRealTimers();
  vi.resetModules();
});
async function harness(singlePage = false) {
  vi.useFakeTimers();
  let content = dailyContentFixture();
  const request = vi.fn((options: { success: (response: unknown) => void }) =>
    options.success({
      statusCode: 200,
      data: {
        requestedFortuneDate: content.fortuneDate,
        resolution: { servedContentVersion: content.versions.contentVersion },
        content,
      },
      header: { "cache-control": "public, max-age=0, s-maxage=60, must-revalidate" },
    }),
  );
  let delayed: ((path: string) => void) | undefined;
  let hold = false;
  const download = vi.fn((o: { url: string; success: (r: unknown) => void }) => {
    if (o.url.includes("mini-program-posters") && hold) {
      delayed = (path) => o.success({ statusCode: 200, tempFilePath: path });
      return;
    }
    o.success({
      statusCode: 200,
      tempFilePath: o.url.includes("mini-program-posters") ? "tmp/poster.png" : "tmp/cover.png",
    });
  });
  const save = vi.fn<(o: { success: () => void; fail: (e: { errMsg: string }) => void }) => void>(
    (o) => o.success(),
  );
  const modal = vi.fn();
  const nativeMenu = vi.fn();
  vi.stubGlobal("wx", {
    request,
    downloadFile: download,
    getImageInfo: (o: { success: () => void }) => o.success(),
    saveImageToPhotosAlbum: save,
    showShareMenu: vi.fn(),
    hideShareMenu: vi.fn(),
    showModal: modal,
    showShareImageMenu: nativeMenu,
    canIUse: () => true,
    getEnterOptionsSync: () => ({ scene: singlePage ? 1154 : 1001 }),
    getLaunchOptionsSync: () => ({ scene: singlePage ? 1154 : 1001 }),
  });
  vi.stubGlobal("Page", (screen: Screen) => {
    page = screen;
    screen.setData = (patch) => Object.assign(screen.data, patch);
  });
  await import("./index");
  page!.onLoad({
    fortuneDate: content.fortuneDate,
    expectedContentVersion: content.versions.contentVersion,
  });
  page!.onShow();
  await vi.advanceTimersByTimeAsync(0);
  return {
    page: page!,
    save,
    download,
    request,
    modal,
    nativeMenu,
    delay: () => {
      hold = true;
    },
    release: (path: string) => delayed?.(path),
    replace: () => {
      content = { ...content, versions: { ...content.versions, contentVersion: "new-version" } };
    },
  };
}
describe("分享页原生行为", () => {
  it("好友和朋友圈保留日期；朋友圈调用微信原生图片菜单", async () => {
    const h = await harness();
    expect(h.page.onShareAppMessage().path).toContain("/pages/today/index?fortuneDate=");
    expect(h.page.onShareTimeline().query).toContain("expectedContentVersion=");
    h.page.timeline();
    await vi.advanceTimersByTimeAsync(0);
    expect(h.nativeMenu).toHaveBeenCalledWith(
      expect.objectContaining({ path: "tmp/poster.png", needShowEntrance: true }),
    );
    expect(h.modal).not.toHaveBeenCalled();
    expect(h.save).not.toHaveBeenCalled();
  });
  it("保存前核对公开内容，拒绝相册权限后可再次主动保存", async () => {
    const h = await harness();
    h.save.mockImplementationOnce((o) =>
      o.fail({ errMsg: "saveImageToPhotosAlbum:fail auth deny" }),
    );
    await h.page.savePoster();
    expect(h.page.data.settings).toBe(true);
    expect(h.page.data.posterMessage).toContain("相册权限");
    await h.page.savePoster();
    expect(h.save).toHaveBeenCalledTimes(2);
    expect(h.page.data.posterMessage).toContain("已保存到相册");
    expect(h.request.mock.calls.length).toBeGreaterThanOrEqual(3);
  });
  it("离开页面或更新版本后的晚到海报不能覆盖新状态", async () => {
    const h = await harness();
    h.delay();
    const pending = h.page.preparePoster();
    await vi.advanceTimersByTimeAsync(0);
    h.replace();
    await h.page.session.refresh();
    h.release("tmp/old.png");
    await pending;
    expect(h.page.data.poster).toBe("");
    const second = h.page.preparePoster();
    await vi.advanceTimersByTimeAsync(0);
    h.page.onHide();
    h.release("tmp/after-hide.png");
    await second;
    expect(h.page.data.poster).toBe("");
    expect(h.save).not.toHaveBeenCalled();
  });
  it("朋友圈单页直接可读，禁止保存、权限和渠道操作", async () => {
    const h = await harness(true);
    expect(h.page.data.status).toBe("ready");
    expect(h.page.data.view?.tiers).toHaveLength(5);
    await h.page.savePoster();
    h.page.timeline();
    expect(h.save).not.toHaveBeenCalled();
    expect(h.modal).not.toHaveBeenCalled();
  });
});
