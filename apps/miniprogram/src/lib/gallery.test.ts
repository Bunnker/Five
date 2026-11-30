import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { dailyContentFixture } from "../../../web/src/test-fixtures/daily-content";
import { libraryDualContentFixture } from "../../../web/src/test-fixtures/library-dual-content";
import type { DailyContent, ViewState } from "./content";
import type { GallerySelection } from "./gallery";
import { registerContentPage } from "./page";
import { getDesignPreviewView } from "../development/design-preview";
import { registerPersonalPage } from "./personal-page";

vi.mock("../config", () => ({
  apiOrigin: "https://api.five.test",
  development: true,
  healingTabVisible: false,
}));
vi.mock("../development/design-preview", () => ({ getDesignPreviewView: vi.fn() }));

type PageHarness = {
  data: ViewState & GallerySelection;
  setData: (patch: Partial<ViewState & GallerySelection>) => void;
  onLoad: (options: Record<string, string>) => void;
  onShow: () => void;
  onHide: () => void;
  onUnload: () => void;
  onPullDownRefresh: () => void;
  selectLook: (event: { currentTarget: { dataset: { lookid: unknown } } }) => void;
  showOutfits: (event?: { detail: { tierCode?: string } }) => void;
  goToday: () => void;
  openMine: () => void;
  onShareAppMessage: () => { title: string; path: string; imageUrl: string };
  onShareTimeline: () => { title: string; query: string; imageUrl: string };
};
type PendingRequest = {
  success: (response: {
    statusCode: number;
    data: unknown;
    header: Record<string, string>;
  }) => void;
};

let page: PageHarness;
let requests: PendingRequest[];
const scrollTo = vi.fn();
const reLaunch = vi.fn();
const navigateBack = vi.fn();
const hideShareMenu = vi.fn();
const navigateTo = vi.fn();

function openPage(detail = false, lookId?: string): void {
  registerContentPage(detail);
  page.onLoad({ fortuneDate: "2026-08-07", ...(lookId ? { lookId } : {}) });
  page.onShow();
}

async function deliver(content: DailyContent, statusCode = 200): Promise<void> {
  const request = requests.shift();
  if (!request) throw new Error("页面没有请求新内容");
  request.success({
    statusCode,
    data: {
      content,
      requestedFortuneDate: content.fortuneDate,
      resolution: { servedContentVersion: content.versions.contentVersion },
    },
    header: { "Cache-Control": "public, max-age=0, s-maxage=60, must-revalidate" },
  });
  await vi.advanceTimersByTimeAsync(0);
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal("FIVE_MINIPROGRAM_DESIGN_PREVIEW", false);
  requests = [];
  scrollTo.mockClear();
  reLaunch.mockClear();
  navigateBack.mockClear();
  hideShareMenu.mockClear();
  navigateTo.mockClear();
  vi.mocked(getDesignPreviewView).mockReset();
  vi.stubGlobal("getCurrentPages", () => [{}]);
  vi.stubGlobal("Page", (options: PageHarness) => {
    page = options;
    page.setData = (patch) => Object.assign(page.data, patch);
  });
  vi.stubGlobal("wx", {
    request: (options: PendingRequest) => requests.push(options),
    pageScrollTo: scrollTo,
    stopPullDownRefresh: vi.fn(),
    reLaunch,
    navigateBack,
    navigateTo,
    hideShareMenu,
    showShareMenu: vi.fn(),
  });
});

afterEach(() => {
  page?.onUnload();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("小程序穿搭选择", () => {
  it.each([
    { target: "home", followAccountAudience: false },
    { target: "calendar", followAccountAudience: false },
    { target: "home", followAccountAudience: true },
  ] as const)(
    "真实男装详情经我的返回$target保留日期，普通详情恢复账号偏好：$followAccountAudience",
    async ({ target, followAccountAudience }) => {
      const content = libraryDualContentFixture("men");
      const lookId = content.looks[0]!.lookId;
      registerContentPage(true);
      page.onLoad({
        fortuneDate: "2026-08-07",
        lookId,
        audience: "men",
        ...(followAccountAudience ? { followAccountAudience: "1" } : {}),
      });
      page.onShow();
      await deliver(content);
      expect(page.data.view?.selectedLook?.lookId).toBe(lookId);
      page.openMine();
      const mine = new URL(navigateTo.mock.lastCall![0].url, "https://local.test");
      expect(mine.searchParams.get("audience")).toBe("men");
      expect(mine.searchParams.get("lookId")).toBe(lookId);
      let personal!: {
        onLoad: (options: Record<string, string>) => void;
        home: () => void;
        calendar: () => void;
      };
      vi.stubGlobal("Page", (options: typeof personal) => {
        personal = options;
      });
      registerPersonalPage();
      personal.onLoad(Object.fromEntries(mine.searchParams));
      personal[target]();
      const returned = new URL(reLaunch.mock.lastCall![0].url, "https://local.test");
      expect(returned.pathname).toBe("/pages/today/index");
      expect(returned.searchParams.get("fortuneDate")).toBe("2026-08-07");
      expect(returned.searchParams.get("audience")).toBe(followAccountAudience ? null : "men");
      expect(returned.searchParams.get("lookId")).toBeNull();
      expect(returned.searchParams.get("section")).toBe(target === "calendar" ? "calendar" : null);
    },
  );

  it.each(["men", undefined] as const)(
    "详情读取失败后仍按原日期与频道返回（%s）",
    async (audience) => {
      registerContentPage(true);
      page.onLoad({
        fortuneDate: "2026-08-07",
        lookId: "look-primary",
        ...(audience ? { audience } : {}),
      });
      page.onShow();
      await deliver(dailyContentFixture(), 404);
      expect(page.data).toMatchObject({ status: "error", view: null });
      page.goToday();
      expect(reLaunch).toHaveBeenCalledWith({
        url: `/pages/today/index?fortuneDate=2026-08-07${audience ? `&audience=${audience}` : ""}`,
      });
    },
  );

  it("按方案身份保留用户选择，刷新重排后图片和说明一起切换到新版本", async () => {
    openPage();
    await deliver(dailyContentFixture());
    page.selectLook({ currentTarget: { dataset: { lookid: "look-alternate" } } });
    expect(page.data.activeLook?.lookId).toBe("look-alternate");
    expect(page.data.activeFormula?.formulaId).toBe("formula-dual");

    page.onPullDownRefresh();
    expect(page.data).toMatchObject({
      status: "loading",
      view: null,
      activeLook: null,
      activeFormula: null,
      detailFormula: null,
    });
    const next = dailyContentFixture("2026-08-07", "content-new");
    next.looks[1].sortOrder = 0;
    next.looks[1].title = "更新后的备选方案";
    next.outfitFormulas[1].title = "更新后的配色说明";
    await deliver(next);
    expect(page.data.activeLook).toMatchObject({
      lookId: "look-alternate",
      title: "更新后的备选方案",
    });
    expect(page.data.activeFormula?.title).toBe("更新后的配色说明");
    expect(page.data.view?.version).toBe("content-new");
  });

  it("方案撤下后回到首个可用方案，读取失败不能继续展示旧图文", async () => {
    openPage();
    await deliver(dailyContentFixture());
    page.selectLook({ currentTarget: { dataset: { lookid: "look-alternate" } } });
    page.onPullDownRefresh();
    const next = dailyContentFixture();
    next.looks = next.looks.filter((look) => look.lookId !== "look-alternate");
    await deliver(next);
    expect(page.data.activeLookId).toBe("look-primary");
    expect(page.data.activeFormula?.formulaId).toBe("formula-mono");

    page.onPullDownRefresh();
    await deliver(next, 503);
    expect(page.data).toMatchObject({
      status: "error",
      view: null,
      activeLookId: "",
      activeLook: null,
      activeFormula: null,
      detailFormula: null,
    });
  });

  it("档位入口按真实配方关联图片，公式和图片重排不会指向错误方案", async () => {
    openPage();
    const content = dailyContentFixture();
    content.looks[1].sortOrder = 0;
    content.outfitFormulas.reverse();
    await deliver(content);
    page.selectLook({ currentTarget: { dataset: { lookid: "look-primary" } } });
    page.showOutfits({ detail: { tierCode: "ci_ji" } });
    expect(page.data.activeLookId).toBe("look-alternate");
    expect(page.data.activeFormula?.formulaId).toBe("formula-dual");
    expect(scrollTo).toHaveBeenLastCalledWith({ selector: "#outfits", duration: 250 });

    page.showOutfits();
    page.selectLook({ currentTarget: { dataset: { lookid: "look-removed" } } });
    expect(page.data.activeLookId).toBe("look-alternate");
  });

  it("详情始终展示当前 lookId 对应配方，隐藏页面立即清空派生图文", async () => {
    openPage(true, "look-alternate");
    const content = dailyContentFixture();
    content.outfitFormulas.reverse();
    await deliver(content);
    expect(page.data.view?.selectedLook?.lookId).toBe("look-alternate");
    expect(page.data.detailFormula?.formulaId).toBe("formula-dual");
    page.onUnload();
    expect(page.data.detailFormula).toBeNull();
    expect(page.data.activeLook).toBeNull();
  });

  it("真实详情分享绑定日期版本，直达详情返回同一天而非强制今天", async () => {
    openPage(true, "look-alternate");
    await deliver(dailyContentFixture("2026-08-07", "content-current"));
    expect(page.onShareAppMessage().path).toBe(
      "/pages/look/index?fortuneDate=2026-08-07&expectedContentVersion=content-current&lookId=look-alternate",
    );
    expect(page.onShareTimeline().query).toBe(
      "fortuneDate=2026-08-07&expectedContentVersion=content-current&lookId=look-alternate",
    );
    expect(page.onShareTimeline().imageUrl).toBe("/assets/share-brand-timeline.png");
    page.openMine();
    expect(navigateTo).toHaveBeenCalledWith({
      url: "/pages/mine/index?fortuneDate=2026-08-07&expectedContentVersion=content-current&lookId=look-alternate",
    });
    page.goToday();
    expect(reLaunch).toHaveBeenCalledWith({
      url: "/pages/today/index?fortuneDate=2026-08-07&expectedContentVersion=content-current",
    });
  });

  it("从首页打开详情时原路返回，保留首页所选日期和位置", async () => {
    vi.stubGlobal("getCurrentPages", () => [{}, {}]);
    openPage(true, "look-primary");
    await deliver(dailyContentFixture());
    page.goToday();
    expect(navigateBack).toHaveBeenCalledWith({ delta: 1, fail: expect.any(Function) });
    expect(reLaunch).not.toHaveBeenCalled();
  });

  it("分享后短暂返回详情时保留仍有效的画面并重新核对服务端", async () => {
    openPage(true, "look-primary");
    await deliver(dailyContentFixture());
    expect(page.data.status).toBe("ready");

    page.onHide();
    page.onShow();

    expect(page.data.status).toBe("ready");
    expect(page.data.view?.selectedLook?.lookId).toBe("look-primary");
    expect(requests).toHaveLength(1);
  });

  it("演示详情不创建请求与刷新会话，分享只能返回安全主入口", async () => {
    openPage(true, "look-primary");
    await deliver(dailyContentFixture());
    const previewView = page.data.view;
    page.onUnload();
    vi.stubGlobal("FIVE_MINIPROGRAM_DESIGN_PREVIEW", true);
    vi.mocked(getDesignPreviewView).mockReturnValue(previewView);
    registerContentPage(true);
    page.onLoad({
      fortuneDate: "2026-08-07",
      lookId: "look-primary",
      designPreview: "1",
      audience: "men",
    });
    page.onShow();
    page.onPullDownRefresh();
    await vi.advanceTimersByTimeAsync(65_000);
    expect(page.data.view).toBe(previewView);
    expect(requests).toHaveLength(0);
    expect(hideShareMenu).toHaveBeenCalled();
    expect(page.onShareAppMessage().path).toBe("/pages/today/index");
    page.openMine();
    expect(navigateTo).toHaveBeenCalledWith({ url: "/pages/mine/index" });
    page.goToday();
    expect(reLaunch).toHaveBeenCalledWith({
      url: "/pages/today/index?designPreview=1&fortuneDate=2026-08-07",
    });
  });

  it("未启用设计构建时忽略演示query，仍走正常内容读取", async () => {
    registerContentPage(true);
    page.onLoad({ fortuneDate: "2026-08-07", lookId: "look-primary", designPreview: "1" });
    page.onShow();
    expect(requests).toHaveLength(1);
    expect(getDesignPreviewView).not.toHaveBeenCalled();
    await deliver(dailyContentFixture());
    expect(page.onShareAppMessage().path).toContain("expectedContentVersion=");
  });
});
