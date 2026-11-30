import { afterEach, describe, expect, it, vi } from "vitest";
import { dailyContentFixture } from "../../../../web/src/test-fixtures/daily-content";
import { type ViewState, type ContentSession } from "../../lib/content";
import { designPreviewPublicDaily } from "../../development/design-preview-public-daily";
vi.mock("../../config", () => ({ apiOrigin: "https://api.five.test" }));

type Screen = {
  data: ViewState & {
    poster: string;
    busy: boolean;
    saving: boolean;
    posterMessage: string;
    settings: boolean;
    singlePage: boolean;
    shareKind: "outfit" | "fortune";
  };
  session: ContentSession;
  setData: (patch: Record<string, unknown>) => void;
  onLoad: (options: Record<string, string>) => void;
  onShow: () => void;
  onHide: () => void;
  onUnload: () => void;
  preparePoster: () => Promise<void>;
  previewPoster: () => void;
  selectKind: (event: { currentTarget: { dataset: { kind: string } } }) => void;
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
async function harness(singlePage = false, entry: Record<string, string> = {}) {
  vi.useFakeTimers();
  let content = dailyContentFixture();
  content.publicDaily = structuredClone(designPreviewPublicDaily["2026-08-09"]!);
  if (entry.audience === "men" || entry.audience === "women") content.audience = entry.audience;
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
  const delayed: Array<(path: string) => void> = [];
  let hold = false;
  let posterNetworkDelay = 0;
  let imageInfoDelay = 0;
  const abortPoster = vi.fn();
  const download = vi.fn(
    (o: { url: string; timeout: number; success: (r: unknown) => void; fail: () => void }) => {
      if (o.url.includes("mini-program-posters") && hold) {
        delayed.push((path) => o.success({ statusCode: 200, tempFilePath: path }));
        return;
      }
      if (o.url.includes("mini-program-posters") && posterNetworkDelay) {
        let complete = false;
        const deadline = setTimeout(() => {
          if (complete) return;
          complete = true;
          o.fail();
        }, o.timeout);
        const response = setTimeout(() => {
          if (complete) return;
          complete = true;
          clearTimeout(deadline);
          o.success({ statusCode: 200, tempFilePath: "tmp/slow-poster.png" });
        }, posterNetworkDelay);
        return {
          abort: () => {
            abortPoster();
            complete = true;
            clearTimeout(deadline);
            clearTimeout(response);
          },
        };
      }
      o.success({
        statusCode: 200,
        tempFilePath: o.url.includes("mini-program-posters") ? "tmp/poster.png" : "tmp/cover.png",
      });
    },
  );
  const save = vi.fn<(o: { success: () => void; fail: (e: { errMsg: string }) => void }) => void>(
    (o) => o.success(),
  );
  const modal = vi.fn();
  const nativeMenu = vi.fn();
  const preview = vi.fn();
  vi.stubGlobal("wx", {
    request,
    downloadFile: download,
    getImageInfo: (o: { success: () => void }) => {
      if (imageInfoDelay) setTimeout(o.success, imageInfoDelay);
      else o.success();
    },
    saveImageToPhotosAlbum: save,
    showShareMenu: vi.fn(),
    hideShareMenu: vi.fn(),
    showModal: modal,
    showShareImageMenu: nativeMenu,
    previewImage: preview,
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
    ...entry,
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
    preview,
    abortPoster,
    delay: () => {
      hold = true;
    },
    slowNetwork: (delay: number) => {
      posterNetworkDelay = delay;
    },
    slowImageInfo: (delay: number) => {
      imageInfoDelay = delay;
    },
    release: (path: string) => delayed.shift()?.(path),
    releaseLatest: (path: string) => delayed.pop()?.(path),
    replace: () => {
      content = { ...content, versions: { ...content.versions, contentVersion: "new-version" } };
    },
    removeFortune: () => {
      delete content.publicDaily;
    },
  };
}
describe("分享页原生行为", () => {
  it("aborts the previous large poster when changing kind or leaving the page", async () => {
    const h = await harness();
    h.slowNetwork(12_000);
    const oldRequest = h.page.preparePoster();
    await vi.advanceTimersByTimeAsync(0);
    h.page.selectKind({ currentTarget: { dataset: { kind: "fortune" } } });
    expect(h.abortPoster).toHaveBeenCalledTimes(1);
    await oldRequest;
    h.page.onHide();
    expect(h.abortPoster).toHaveBeenCalledTimes(2);
    await vi.advanceTimersByTimeAsync(12_000);
    expect(h.page.data.poster).toBe("");
    expect(h.page.data.busy).toBe(false);
  });

  it("aborts an outstanding native-menu poster transfer when leaving", async () => {
    const h = await harness(false, { kind: "fortune" });
    h.slowNetwork(12_000);
    h.page.timeline();
    await vi.advanceTimersByTimeAsync(0);
    h.page.onHide();
    expect(h.abortPoster).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(12_000);
    expect(h.nativeMenu).not.toHaveBeenCalled();
  });

  it("keeps a valid long fortune poster pending on a slow connection and then displays it", async () => {
    const h = await harness(false, { kind: "fortune" });
    h.slowNetwork(12_000);
    const pending = h.page.preparePoster();
    await vi.advanceTimersByTimeAsync(9_100);
    expect(h.page.data.busy).toBe(true);
    await vi.advanceTimersByTimeAsync(3_000);
    await pending;
    expect(h.page.data.poster).toBe("tmp/slow-poster.png");
    expect(h.page.data.posterMessage).toContain("完整长图已准备好");
  });

  it("allows the native image decoder its own time after a successful download", async () => {
    const h = await harness(false, { kind: "fortune" });
    h.slowNetwork(7_900);
    h.slowImageInfo(1_800);
    const pending = h.page.preparePoster();
    await vi.advanceTimersByTimeAsync(9_800);
    await pending;
    expect(h.page.data.poster).toBe("tmp/slow-poster.png");
    expect(h.page.data.posterMessage).toContain("完整长图已准备好");
  });

  it("previews and saves the same complete fortune image without a cropped derivative", async () => {
    const h = await harness(false, { kind: "fortune", homeSection: "fortune" });
    expect(h.page.data.posterMessage).toContain("保存后可分享到朋友圈或群聊");
    h.page.previewPoster();
    expect(h.preview).toHaveBeenCalledWith({ current: "tmp/poster.png", urls: ["tmp/poster.png"] });
    await h.page.savePoster();
    expect(h.save).toHaveBeenCalledWith(expect.objectContaining({ filePath: "tmp/poster.png" }));
    expect(h.page.data.posterMessage).toContain("完整长图已保存");
    expect(h.page.data.posterMessage).toContain("朋友圈或群聊");
    h.page.onHide();
    h.preview.mockClear();
    h.page.previewPoster();
    expect(h.preview).not.toHaveBeenCalled();
  });
  it("opens the current section's real poster, switches kinds, and keeps outfit audience", async () => {
    const h = await harness(false, { kind: "fortune", homeSection: "fortune", audience: "men" });
    expect(h.page.data.shareKind).toBe("fortune");
    expect(h.page.data.poster).toBe("tmp/poster.png");
    expect(
      h.download.mock.calls.some(
        ([o]) => o.url.includes("mini-program-posters") && o.url.endsWith("?kind=fortune"),
      ),
    ).toBe(true);
    expect(h.page.onShareAppMessage().path).toContain("homeSection=fortune");
    expect(h.page.onShareAppMessage().path).not.toContain("audience");
    h.page.selectKind({ currentTarget: { dataset: { kind: "outfit" } } });
    await vi.advanceTimersByTimeAsync(0);
    expect(h.page.data.shareKind).toBe("outfit");
    expect(
      h.download.mock.calls.some(
        ([o]) => o.url.includes("mini-program-posters") && o.url.endsWith("?audience=men"),
      ),
    ).toBe(true);
    expect(h.page.onShareAppMessage().path).toContain("audience=men");
    expect(h.page.onShareAppMessage().path).not.toContain("kind=fortune");
  });

  it("switching poster kind cancels a previous image and prevents that image from being saved", async () => {
    const h = await harness();
    h.delay();
    const pending = h.page.preparePoster();
    await vi.advanceTimersByTimeAsync(0);
    h.page.selectKind({ currentTarget: { dataset: { kind: "fortune" } } });
    // The auto-preview for the new kind is allowed; the old image cannot fill it.
    expect(h.page.data.poster).toBe("");
    h.releaseLatest("tmp/fortune.png");
    await vi.advanceTimersByTimeAsync(0);
    expect(h.page.data.shareKind).toBe("fortune");
    expect(h.page.data.poster).toBe("tmp/fortune.png");
    expect(h.save).not.toHaveBeenCalled();
    // Release the old request through its bounded timeout; its completion cannot clear the new one.
    await vi.advanceTimersByTimeAsync(50_000);
    await pending;
    expect(h.page.data.poster).toBe("tmp/fortune.png");
    expect(h.page.data.busy).toBe(false);
  });

  it("missing fortune remains explicit and never downloads an outfit poster under the fortune label", async () => {
    const h = await harness();
    h.removeFortune();
    await h.page.session.refresh();
    h.download.mockClear();
    h.page.selectKind({ currentTarget: { dataset: { kind: "fortune" } } });
    await vi.advanceTimersByTimeAsync(0);
    expect(h.page.data.poster).toBe("");
    expect(h.page.data.posterMessage).toContain("运势尚未准备好");
    expect(h.download.mock.calls.some(([o]) => o.url.includes("mini-program-posters"))).toBe(false);
    h.page.timeline();
    expect(h.nativeMenu).not.toHaveBeenCalled();
  });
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
