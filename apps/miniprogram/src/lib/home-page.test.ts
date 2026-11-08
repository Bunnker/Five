import { publicCalendarFixture } from "../../../web/src/test-fixtures/public-calendar";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { dailyContentFixture } from "../../../web/src/test-fixtures/daily-content";
import type { DailyContent, ViewState } from "./content";
import type { GallerySelection } from "./gallery";
import type { HomeDateCell, HomeTier } from "./home-model";
import { registerHomePage } from "./home-page";
import { WechatAuthSession, type WechatAuthPorts } from "./wechat-auth";
import { getWechatAuthSession } from "./wechat-auth-wx";
import type { components } from "@five/api-contract";

vi.mock("../config", () => ({ apiOrigin: "https://api.five.test", development: true }));
vi.mock("./wechat-auth-wx", () => ({ getWechatAuthSession: vi.fn() }));
type Click = { currentTarget: { dataset: Record<string, string> } };
type Harness = {
  data: ViewState &
    GallerySelection & {
      designPreview: boolean;
      readable: boolean;
      introOpen: boolean;
      addBannerVisible: boolean;
      access: string;
      selectedDate: string;
      month: string;
      dateChips: HomeDateCell[];
      calendarCells: HomeDateCell[];
      homeTiers: HomeTier[];
      heroColors: unknown[];
      screenName: string;
      paletteTitle: string;
      sheetOpen: boolean;
      fortuneSheetOpen: boolean;
      previewMember: boolean;
      authPhase: string;
      authLabel: string;
      authBusy: boolean;
      authMessage: string;
      audience: components["schemas"]["UserAudience"];
      audienceExplicit: boolean;
      audienceSaving: boolean;
      audienceMessage: string;
    };
  setData: (patch: Partial<Harness["data"]>) => void;
  onLoad: (options: Record<string, string>) => void;
  onShow: () => void;
  onHide: () => void;
  onUnload: () => void;
  onPullDownRefresh: () => void;
  onShareAppMessage: () => { path: string; title: string; imageUrl: string };
  onShareTimeline: () => { query: string; title: string; imageUrl: string };
  goToday: () => void;
  selectDate: (event: Click) => void;
  switchScreen: (event: Click) => void;
  openHealing: (event: Click) => void;
  shiftMonth: (event: Click) => void;
  toggleTime: () => void;
  toggleMember: () => void;
  openSheet: () => void;
  closeSheet: () => void;
  openFortuneSheet: () => void;
  closeFortuneSheet: () => void;
  fortuneSheetTouchStart: (event: { touches: { clientX: number; clientY: number }[] }) => void;
  fortuneSheetTouchEnd: (event: { changedTouches: { clientX: number; clientY: number }[] }) => void;
  unlockDay: () => void;
  swipeStart: (event: { touches: { clientX: number; clientY: number }[] }) => void;
  swipeEnd: (event: { changedTouches: { clientX: number; clientY: number }[] }) => void;
  finishIntro: (event: { detail: { add: boolean } }) => void;
  openAddGuide: () => void;
  dismissAddBanner: () => void;
  previewShare: () => void;
  toggleTier: (event: { detail: { tierCode: string } }) => void;
  showOutfits: (event: { detail: { tierCode: string } }) => void;
  selectLook: (event: Click) => void;
  openLook: (event: { detail: { lookId: string } }) => void;
  switchAudience: (event: Click) => void;
  saveAudience: () => void;
};
type PendingRequest = {
  url: string;
  success: (response: {
    statusCode: number;
    data: unknown;
    header: Record<string, string>;
  }) => void;
};
let page: Harness;
let requests: PendingRequest[];
let calendarRequests: PendingRequest[];
const hideShare = vi.fn(),
  showShare = vi.fn(),
  disableAlertBeforeUnload = vi.fn(),
  navigate = vi.fn(),
  scroll = vi.fn(),
  toast = vi.fn(),
  modal = vi.fn();
const getStorage = vi.fn(),
  setStorage = vi.fn();
const actionSheet =
  vi.fn<
    (options: { itemList: string[]; success: (result: { tapIndex: number }) => void }) => void
  >();
const authLogin = vi.fn<WechatAuthPorts["login"]>();
const authRequest = vi.fn<WechatAuthPorts["request"]>();
const authToken = "t".repeat(43);
const authIdentity = { expiresAt: "2026-09-18T04:00:00Z", user: { id: "test-wechat-user" } };

function open(options: Record<string, string> = { designPreview: "1" }): void {
  registerHomePage();
  page.onLoad(options);
  page.onShow();
}
function clickDate(date: string): void {
  page.selectDate({ currentTarget: { dataset: { date } } });
}
async function deliver(
  content: DailyContent,
  statusCode = 200,
  pending = requests.shift(),
): Promise<void> {
  if (!pending) throw new Error("未请求内容");
  pending.success({
    statusCode,
    data: {
      content,
      ...(new URL(pending.url).pathname.endsWith("/today")
        ? {
            publicContentContext: {
              servedFortuneDate: content.fortuneDate,
              advancedFromCivilDate: false,
            },
            requestContext: {
              civilDate: content.fortuneDate,
              shichen: "午",
              crossedDayBoundary: false,
            },
          }
        : {}),
      requestedFortuneDate: content.fortuneDate,
      resolution: { servedContentVersion: content.versions.contentVersion },
    },
    header: { "Cache-Control": "public, max-age=0, s-maxage=60, must-revalidate" },
  });
  await vi.advanceTimersByTimeAsync(0);
}

function channelContent(date: string, channel: "women" | "men"): DailyContent {
  const content = dailyContentFixture(date);
  const audience =
    channel === "men"
      ? { code: "adult_men", label: "成年男性" }
      : { code: "adult_women", label: "成年女性" };
  content.audience = channel;
  content.looks = content.looks.map((look) => ({ ...look, audience }));
  const primary = content.looks[0]!;
  content.looks.push({
    ...primary,
    lookId: "look-third",
    sortOrder: 3,
    requiredForPublish: false,
    coverImage: { ...primary.coverImage, assetId: "asset-third" },
  });
  content.outfitFormulas = content.outfitFormulas.map((formula) => ({
    ...formula,
    audience,
    lookIds:
      formula.formulaId === primary.formulaId
        ? [...formula.lookIds, "look-third"]
        : formula.lookIds,
  }));
  return content;
}

function publicDailyContent(date = "2026-08-07"): DailyContent {
  const content = dailyContentFixture(date);
  content.publicDaily = {
    fortune: {
      title: "稳中有进",
      summary: "先稳住节奏，再把一件重要的事推进到底。",
      action: "减少分心，给手头事项留出完整时间。",
      disclaimer: "公共日期内容，仅供传统文化参考。",
      algorithmVersion: "public-daily-fortune-v1",
    },
    numbers: {
      algorithmVersion: "date-seed-sha256-v1-compatible",
      count: 3,
      pool: 49,
      values: [5, 36, 46],
    },
    zodiacs: {
      algorithmVersion: "daily-zodiac-relations-v1",
      items: [
        { name: "兔", iconKey: "zodiac-兔" },
        { name: "虎", iconKey: "zodiac-虎" },
        { name: "马", iconKey: "zodiac-马" },
      ],
    },
  };
  return content;
}

beforeEach(() => {
  vi.useFakeTimers();
  getStorage.mockReset().mockReturnValue(true);
  setStorage.mockReset();
  requests = [];
  calendarRequests = [];
  for (const spy of [
    hideShare,
    showShare,
    disableAlertBeforeUnload,
    navigate,
    scroll,
    toast,
    modal,
    actionSheet,
  ])
    spy.mockClear();
  authLogin.mockReset().mockResolvedValue("wx-code-on-click");
  authRequest.mockReset().mockImplementation((request) =>
    Promise.resolve(
      request.method === "DELETE"
        ? { status: 204 }
        : {
            status: 200,
            data:
              request.method === "POST"
                ? { ...authIdentity, accessToken: authToken, tokenType: "Bearer" }
                : authIdentity,
          },
    ),
  );
  vi.mocked(getWechatAuthSession).mockReturnValue(
    new WechatAuthSession({
      configured: true,
      login: authLogin,
      request: authRequest,
      read: () => null,
      write: () => {},
      clear: () => {},
      now: () => Date.parse("2026-09-11T04:00:00Z"),
    }),
  );
  vi.stubGlobal("FIVE_MINIPROGRAM_DESIGN_PREVIEW", true);
  vi.stubGlobal("Page", (options: Harness) => {
    page = options;
    page.setData = (patch) => Object.assign(page.data, patch);
  });
  vi.stubGlobal("wx", {
    request: (request: PendingRequest) =>
      (request.url.includes("/api/v1/calendar?") ? calendarRequests : requests).push(request),
    pageScrollTo: scroll,
    navigateTo: navigate,
    showShareMenu: showShare,
    hideShareMenu: hideShare,
    disableAlertBeforeUnload,
    showModal: modal,
    getStorageSync: getStorage,
    setStorageSync: setStorage,
    showToast: toast,
    showActionSheet: actionSheet,
    stopPullDownRefresh: vi.fn(),
    reLaunch: vi.fn(),
  });
});
afterEach(() => {
  page?.onUnload();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("首页原生日期与设计预览", () => {
  it("穿搭服务尚未响应时也可进入疗愈，匿名打开两个分包入口", () => {
    open({});
    page.switchScreen({ currentTarget: { dataset: { screen: "healing" } } });
    expect(page.data.screenName).toBe("healing");
    for (const practice of ["say", "practice"]) {
      page.openHealing({ currentTarget: { dataset: { practice } } });
      expect(navigate).toHaveBeenLastCalledWith({
        url: `/jido/pages/${practice}/index`,
        fail: expect.any(Function),
      });
    }
    page.openHealing({ currentTarget: { dataset: { practice: "../profile" } } });
    expect(navigate).toHaveBeenCalledTimes(2);
    expect(authLogin).not.toHaveBeenCalled();
  });

  it("疗愈深链和往返保留标签，首页数据到达不弹穿搭引导或分享菜单", async () => {
    getStorage.mockReturnValue(false);
    open({ section: "healing" });
    await deliver(dailyContentFixture());
    expect(page.data.screenName).toBe("healing");
    expect(page.data.introOpen).toBe(false);
    expect(showShare).not.toHaveBeenCalled();
    page.onHide();
    page.onShow();
    expect(page.data.screenName).toBe("healing");
    page.switchScreen({ currentTarget: { dataset: { screen: "calendar" } } });
    expect(page.data.screenName).toBe("calendar");
    page.switchScreen({ currentTarget: { dataset: { screen: "home" } } });
    expect(page.data.screenName).toBe("home");
  });

  it("疗愈页横向手势不会切换日期或触发未来日期提示", () => {
    open();
    const date = page.data.selectedDate;
    page.switchScreen({ currentTarget: { dataset: { screen: "healing" } } });
    page.swipeStart({ touches: [{ clientX: 300, clientY: 100 }] });
    page.swipeEnd({ changedTouches: [{ clientX: 30, clientY: 100 }] });
    expect(page.data.selectedDate).toBe(date);
    expect(page.data.screenName).toBe("healing");
    expect(toast).not.toHaveBeenCalled();
  });

  it("主页清理离开确认，系统右滑返回不再弹阻止提示", () => {
    open({});
    expect(disableAlertBeforeUnload).toHaveBeenCalledOnce();
  });

  it("未登录冷启动直接浏览公开图文，多次返回与重新进入均不弹登录", async () => {
    open({});
    await deliver(dailyContentFixture());
    expect(page.data).toMatchObject({ authPhase: "anonymous", readable: true });
    expect(page.data.homeTiers).toHaveLength(5);
    for (let visit = 0; visit < 2; visit++) {
      page.onHide();
      page.onShow();
      await vi.advanceTimersByTimeAsync(0);
    }
    page.onUnload();
    open({});
    await vi.advanceTimersByTimeAsync(0);
    expect(modal).not.toHaveBeenCalled();
    expect(authLogin).not.toHaveBeenCalled();
    expect(authRequest).not.toHaveBeenCalled();
  });

  it("首页常驻公共运势、三个数字和三个生肖，只有运势横框打开抽屉", async () => {
    open({ fortuneDate: "2026-08-07" });
    await deliver(publicDailyContent());
    expect(page.data.view?.publicDaily).toMatchObject({
      fortune: { title: "稳中有进" },
      numbers: { values: [5, 36, 46] },
      zodiacs: { items: [{ name: "兔" }, { name: "虎" }, { name: "马" }] },
    });
    expect(page.data.fortuneSheetOpen).toBe(false);
    page.openFortuneSheet();
    expect(page.data.fortuneSheetOpen).toBe(true);
    page.closeFortuneSheet();
    expect(page.data.fortuneSheetOpen).toBe(false);
    page.openFortuneSheet();
    page.fortuneSheetTouchStart({ touches: [{ clientX: 100, clientY: 600 }] });
    page.fortuneSheetTouchEnd({ changedTouches: [{ clientX: 100, clientY: 680 }] });
    expect(page.data.fortuneSheetOpen).toBe(false);
  });

  it("匿名用户可进入日历、选择公开日期和打开穿搭详情", async () => {
    open({ section: "calendar" });
    await deliver(dailyContentFixture());
    expect(page.data.screenName).toBe("calendar");
    clickDate(dailyContentFixture().fortuneDate);
    await vi.advanceTimersByTimeAsync(0);
    const look = dailyContentFixture().looks[0]!;
    page.openLook({ detail: { lookId: look.lookId } });
    expect(navigate).toHaveBeenCalledWith({
      url: expect.stringContaining("/pages/look/index?"),
    });
    expect(modal).not.toHaveBeenCalled();
    expect(authLogin).not.toHaveBeenCalled();
  });

  it("已有登录恢复后继续浏览，退出并返回首页不再提示登录", async () => {
    vi.mocked(getWechatAuthSession).mockReturnValue(
      new WechatAuthSession({
        configured: true,
        login: authLogin,
        request: authRequest,
        read: () => ({ accessToken: authToken, expiresAt: authIdentity.expiresAt }),
        write: () => {},
        clear: () => {},
        now: () => Date.parse("2026-09-11T04:00:00Z"),
      }),
    );
    open({});
    await vi.advanceTimersByTimeAsync(0);
    expect(page.data.authPhase).toBe("authenticated");
    expect(JSON.stringify(page.data)).not.toContain(authToken);
    await getWechatAuthSession().logout();
    page.onHide();
    page.onShow();
    await vi.advanceTimersByTimeAsync(0);
    expect(page.data.authPhase).toBe("anonymous");
    expect(modal).not.toHaveBeenCalled();
    expect(authLogin).not.toHaveBeenCalled();
  });

  it("失效会话回到匿名浏览，不自动索取新的微信登录", async () => {
    authRequest.mockResolvedValue({ status: 401 });
    vi.mocked(getWechatAuthSession).mockReturnValue(
      new WechatAuthSession({
        configured: true,
        login: authLogin,
        request: authRequest,
        read: () => ({ accessToken: authToken, expiresAt: authIdentity.expiresAt }),
        write: () => {},
        clear: () => {},
        now: () => Date.parse("2026-09-11T04:00:00Z"),
      }),
    );
    open({});
    await deliver(dailyContentFixture());
    expect(page.data).toMatchObject({ authPhase: "anonymous", readable: true });
    expect(modal).not.toHaveBeenCalled();
    expect(authLogin).not.toHaveBeenCalled();
  });

  it("恢复网络失败不弹窗或重新登录，公开内容仍可浏览", async () => {
    authRequest.mockRejectedValue(new Error("offline"));
    vi.mocked(getWechatAuthSession).mockReturnValue(
      new WechatAuthSession({
        configured: true,
        login: authLogin,
        request: authRequest,
        read: () => ({ accessToken: authToken, expiresAt: authIdentity.expiresAt }),
        write: () => {},
        clear: () => {},
        now: () => Date.parse("2026-09-11T04:00:00Z"),
      }),
    );
    open({});
    await deliver(dailyContentFixture());
    expect(page.data).toMatchObject({ authPhase: "unverified", readable: true });
    expect(modal).not.toHaveBeenCalled();
    expect(authLogin).not.toHaveBeenCalled();
  });

  it("旧的提示标记不影响匿名浏览，设计预览也不弹登录", async () => {
    getStorage.mockReturnValue(true);
    open();
    await vi.advanceTimersByTimeAsync(0);
    expect(page.data.readable).toBe(true);
    expect(modal).not.toHaveBeenCalled();
    expect(authLogin).not.toHaveBeenCalled();
    expect(setStorage).not.toHaveBeenCalled();
  });

  it("朋友圈单页保持匿名且不显示登录提示", async () => {
    Object.assign(wx, { getLaunchOptionsSync: () => ({ scene: 1154 }) });
    open({});
    await vi.advanceTimersByTimeAsync(0);
    expect(modal).not.toHaveBeenCalled();
    expect(authLogin).not.toHaveBeenCalled();
    expect(authRequest).not.toHaveBeenCalled();
  });

  it("全部已知日期显示日五行而非推荐色；12点只开放明天正文，不擅自切日", () => {
    open();
    expect(page.data.selectedDate).toBe("2026-08-09");
    expect(page.data.dateChips[0]).toMatchObject({ element: "木", access: "free" });
    expect(page.data.dateChips.map((day) => day.statusText)).toEqual([
      "木",
      "土",
      "火",
      "火",
      "土",
      "金",
      "金",
      "土",
    ]);
    expect(page.data.dateChips[1]).toMatchObject({ element: "土", access: "soon" });
    expect(page.data.dateChips[5]).toMatchObject({ element: "金", access: "preparing" });
    expect(
      page.data.calendarCells
        .filter((cell) => cell.disabled)
        .every((cell) => !cell.element && !cell.statusText),
    ).toBe(true);
    page.toggleTime();
    expect(page.data.selectedDate).toBe("2026-08-09");
    expect(page.data.dateChips[1]).toMatchObject({ element: "土", access: "free" });
    page.swipeStart({ touches: [{ clientX: 300, clientY: 200 }] });
    page.swipeEnd({ changedTouches: [{ clientX: 80, clientY: 205 }] });
    expect(page.data).toMatchObject({
      selectedDate: "2026-08-10",
      paletteTitle: "明日宜穿",
      readable: true,
      sheetOpen: false,
    });
    expect(page.data.view?.tiers[0].elementLabel).toBe("金");
    expect(page.data.view?.looks).toEqual([]);
  });

  it("未解锁与准备中不留图文；单日解锁只作用于所选日，会员也不能打开准备中", () => {
    open();
    clickDate("2026-08-11");
    expect(page.data).toMatchObject({
      view: null,
      readable: false,
      homeTiers: [],
      heroColors: [],
      sheetOpen: true,
    });
    page.closeSheet();
    expect(page.data).toMatchObject({ view: null, readable: false, sheetOpen: false });
    clickDate("2026-08-11");
    expect(page.data.sheetOpen).toBe(true);
    page.unlockDay();
    expect(page.data).toMatchObject({ access: "unlocked", readable: true, sheetOpen: false });
    clickDate("2026-08-11");
    expect(page.data.sheetOpen).toBe(false);
    clickDate("2026-08-12");
    expect(page.data.access).toBe("locked");
    expect(page.data.sheetOpen).toBe(true);
    page.toggleMember();
    expect(page.data.readable).toBe(true);
    expect(page.data.sheetOpen).toBe(false);
    clickDate("2026-08-14");
    expect(page.data).toMatchObject({
      access: "preparing",
      view: null,
      readable: false,
      heroColors: [],
      homeTiers: [],
      activeLook: null,
    });
    page.openSheet();
    expect(page.data.sheetOpen).toBe(false);
    expect(page.onShareAppMessage().path).toBe("/pages/today/index");
  });

  it("月历点选锁定日直接说明解锁，取消后保留摘要而不泄露正文", () => {
    open();
    page.switchScreen({ currentTarget: { dataset: { screen: "calendar" } } });
    expect(page.data.calendarCells.find((cell) => cell.date === "2026-08-11")).toMatchObject({
      element: "火",
      statusText: "火",
      access: "locked",
    });
    clickDate("2026-08-11");
    expect(page.data).toMatchObject({
      screenName: "home",
      selectedDate: "2026-08-11",
      access: "locked",
      sheetOpen: true,
      view: null,
      homeTiers: [],
    });
    page.closeSheet();
    expect(page.data).toMatchObject({
      sheetOpen: false,
      readable: false,
      heroColors: [],
      view: null,
    });
    clickDate("2026-08-09");
    expect(page.data).toMatchObject({ access: "free", readable: true, sheetOpen: false });
  });

  it("横滑到锁定日打开说明；上午明天只保留免费开放提示", () => {
    open();
    clickDate("2026-08-10");
    expect(page.data).toMatchObject({
      access: "soon",
      readable: false,
      sheetOpen: false,
      view: null,
    });
    page.swipeStart({ touches: [{ clientX: 300, clientY: 200 }] });
    page.swipeEnd({ changedTouches: [{ clientX: 80, clientY: 205 }] });
    expect(page.data).toMatchObject({
      selectedDate: "2026-08-11",
      access: "locked",
      sheetOpen: true,
      readable: false,
      view: null,
      heroColors: [],
      homeTiers: [],
    });
  });

  it("日历沿用选中日期，展开只保留一档且切日收起", () => {
    open();
    for (const tier of page.data.homeTiers.filter((item) =>
      ["jiao_cha", "bu_li"].includes(item.tierCode),
    )) {
      expect(tier.guide.advice).toContain("已经穿了或想穿");
      expect(tier.guide.advice).toContain("今天的大吉色点缀，比如红色的丝巾、包或耳饰");
    }
    page.toggleTier({ detail: { tierCode: "da_ji" } });
    expect(
      page.data.homeTiers.filter((tier) => tier.expanded).map((tier) => tier.tierCode),
    ).toEqual(["da_ji"]);
    page.toggleTier({ detail: { tierCode: "ci_ji" } });
    expect(
      page.data.homeTiers.filter((tier) => tier.expanded).map((tier) => tier.tierCode),
    ).toEqual(["ci_ji"]);
    page.toggleMember();
    clickDate("2026-08-11");
    expect(page.data).toMatchObject({ readable: true, sheetOpen: false });
    expect(page.data.homeTiers.some((tier) => tier.expanded)).toBe(false);
    page.switchScreen({ currentTarget: { dataset: { screen: "calendar" } } });
    expect(page.data.calendarCells.find((cell) => cell.active)?.date).toBe("2026-08-11");
    clickDate("2026-08-10");
    expect(page.data).toMatchObject({ selectedDate: "2026-08-10", screenName: "home" });
    for (const tier of page.data.homeTiers.filter((item) =>
      ["jiao_cha", "bu_li"].includes(item.tierCode),
    )) {
      expect(tier.guide.advice).toContain("这天的大吉色点缀，比如白色的丝巾、包或耳饰");
      expect(tier.guide.advice).not.toContain("红色");
    }
  });

  it("预览详情按方案身份跳转，分享只打开说明，不生成真实演示分享路径", () => {
    open();
    page.showOutfits({ detail: { tierCode: "ping" } });
    expect(page.data.activeLookId).toBe("demo-look-triple");
    expect(page.data.activeFormula?.slots.some((slot) => slot.tierCode === "ping")).toBe(true);
    page.openLook({ detail: { lookId: "demo-look-triple" } });
    expect(navigate).toHaveBeenLastCalledWith({
      url: "/pages/look/index?designPreview=1&fortuneDate=2026-08-09&lookId=demo-look-triple",
    });
    page.previewShare();
    expect(modal).toHaveBeenCalledOnce();
    expect(showShare).not.toHaveBeenCalled();
    expect(hideShare).toHaveBeenCalled();
    expect(page.onShareAppMessage()).toEqual({
      title: "每日五行 · 穿搭参考",
      path: "/pages/today/index",
      imageUrl: "/assets/share-brand-friend.png",
    });
    clickDate("2026-08-12");
    modal.mockClear();
    page.previewShare();
    expect(modal).not.toHaveBeenCalled();
  });

  it("原生分享使用已下载B版，朋友圈保留所选日期与版本", async () => {
    vi.stubGlobal("FIVE_MINIPROGRAM_DESIGN_PREVIEW", false);
    Object.assign(wx, {
      downloadFile: (options: { url: string; success: (result: unknown) => void }) =>
        options.success({
          statusCode: 200,
          tempFilePath: options.url.endsWith("friend") ? "tmp/b-friend.png" : "tmp/b-square.png",
        }),
      getImageInfo: (options: { success: () => void }) => options.success(),
    });
    open({ fortuneDate: "2026-08-07" });
    await deliver(dailyContentFixture());
    expect(page.onShareAppMessage().imageUrl).toBe("tmp/b-friend.png");
    expect(page.onShareTimeline()).toMatchObject({
      imageUrl: "tmp/b-square.png",
      query: page.onShareAppMessage().path.split("?")[1],
    });
    expect(showShare).toHaveBeenLastCalledWith({ menus: ["shareAppMessage", "shareTimeline"] });
    clickDate("2026-08-08");
    expect(page.onShareAppMessage().imageUrl).toBe("/assets/share-brand-friend.png");
  });

  it("正常构建忽略演示权益，七日条与月历点击后查询真实日期", async () => {
    vi.stubGlobal("FIVE_MINIPROGRAM_DESIGN_PREVIEW", false);
    open({ designPreview: "1", fortuneDate: "2026-08-07", member: "1" });
    expect(requests).toHaveLength(1);
    expect(page.data.designPreview).toBe(false);
    await deliver(dailyContentFixture());
    expect(page.data.dateChips).toEqual([]);
    page.switchScreen({ currentTarget: { dataset: { screen: "calendar" } } });
    expect(page.data.calendarCells.find((cell) => cell.date === "2026-08-11")).toMatchObject({
      disabled: false,
      element: "",
      statusText: "—",
    });
    expect(page.onShareAppMessage().path).toContain("expectedContentVersion=");
    expect(page.onShareAppMessage().path).not.toContain("designPreview");
    clickDate("2026-08-11");
    page.openSheet();
    expect(page.data).toMatchObject({ selectedDate: "2026-08-11", sheetOpen: false, view: null });
    expect(requests[0]?.url).toBe(
      "https://api.five.test/api/v1/daily/2026-08-11?channelId=organic",
    );
    await deliver(dailyContentFixture("2026-08-11", "chosen-date-version"));
    expect(page.data.view).toMatchObject({ date: "2026-08-11", version: "chosen-date-version" });
    expect(page.onShareAppMessage().path).toContain("fortuneDate=2026-08-11");
  });

  it("切日丢弃旧请求，未发布日清空图文并仍能通过日历选回已发布日", async () => {
    open({ fortuneDate: "2026-08-07" });
    await deliver(dailyContentFixture());
    clickDate("2026-08-08");
    const old = requests.shift();
    clickDate("2026-08-09");
    expect(page.data).toMatchObject({ selectedDate: "2026-08-09", view: null, activeLook: null });
    await deliver(dailyContentFixture("2026-08-09"), 404);
    await deliver(dailyContentFixture("2026-08-08"), 200, old);
    expect(page.data).toMatchObject({ selectedDate: "2026-08-09", status: "error", view: null });
    expect(page.onShareAppMessage().path).toBe("/pages/today/index");
    page.switchScreen({ currentTarget: { dataset: { screen: "calendar" } } });
    expect(page.data.calendarCells.find((cell) => cell.date === "2026-08-07")?.disabled).toBe(
      false,
    );
    clickDate("2026-08-07");
    await deliver(dailyContentFixture());
    expect(page.data).toMatchObject({
      selectedDate: "2026-08-07",
      status: "ready",
      readable: true,
    });
  });

  it("返回当前内容重新请求today，采用服务端日期并丢弃选中日的旧版本", async () => {
    open({ fortuneDate: "2026-08-07", expectedContentVersion: "old" });
    await deliver(dailyContentFixture());
    page.goToday();
    expect(page.data.view).toBeNull();
    expect(page.data.selectedDate).toBe("");
    const pending = requests.shift();
    expect(pending?.url).toBe("https://api.five.test/api/v1/today");
    pending?.success({
      statusCode: 200,
      data: {
        content: dailyContentFixture("2026-09-01", "current-version"),
        publicContentContext: { servedFortuneDate: "2026-09-01", advancedFromCivilDate: false },
        requestContext: { civilDate: "2026-09-01", shichen: "午", crossedDayBoundary: false },
      },
      header: { "Cache-Control": "public, max-age=0, s-maxage=60, must-revalidate" },
    });
    await vi.advanceTimersByTimeAsync(0);
    expect(page.data).toMatchObject({
      selectedDate: "2026-09-01",
      status: "ready",
      view: { version: "current-version" },
    });
    expect(page.data.calendarCells.some((cell) => cell.date === "2026-09-01" && cell.active)).toBe(
      true,
    );
  });

  it("真实日期摘要填满七日日五行，选中高亮不替换今天和明天标签", async () => {
    open({});
    const daily = dailyContentFixture("2026-09-16");
    daily.calendar.dayElement = "fire";
    daily.calendar.dayElementLabel = "火";
    requests.shift()?.success({
      statusCode: 200,
      data: {
        content: daily,
        publicContentContext: {
          servedFortuneDate: "2026-09-16",
          advancedFromCivilDate: false,
        },
        requestContext: {
          civilDate: "2026-09-16",
          shichen: "午",
          crossedDayBoundary: false,
        },
      },
      header: { "Cache-Control": "public, max-age=0, s-maxage=60, must-revalidate" },
    });
    await vi.advanceTimersByTimeAsync(0);
    const summary = calendarRequests.shift();
    expect(summary?.url).toContain("startDate=2026-09-16&endDate=2026-09-22");
    summary?.success({
      statusCode: 200,
      data: publicCalendarFixture("2026-09-16", "2026-09-22"),
      header: { "Cache-Control": "public, max-age=0, s-maxage=60, must-revalidate" },
    });
    await vi.advanceTimersByTimeAsync(0);
    expect(page.data.dateChips.map((d) => d.statusText)).toEqual([
      "火",
      "火",
      "土",
      "金",
      "木",
      "木",
      "木",
    ]);
    expect(page.data.dateChips[0]).toMatchObject({ label: "今天", active: true });
    expect(page.data.dateChips[1]).toMatchObject({ label: "明天", active: false });
    expect(page.data.dateChips.every((d) => d.label !== "所选")).toBe(true);
  });

  it("首页日期从服务端民用今天开始，18点切到明日也不露出昨天", async () => {
    vi.stubGlobal("FIVE_MINIPROGRAM_DESIGN_PREVIEW", false);
    open({});
    requests.shift()?.success({
      statusCode: 200,
      data: {
        content: dailyContentFixture("2026-09-25"),
        publicContentContext: {
          servedFortuneDate: "2026-09-25",
          advancedFromCivilDate: true,
        },
        requestContext: {
          civilDate: "2026-09-24",
          shichen: "酉",
          crossedDayBoundary: false,
        },
      },
      header: { "Cache-Control": "public, max-age=0, s-maxage=60, must-revalidate" },
    });
    await vi.advanceTimersByTimeAsync(0);
    expect(page.data.dateChips.map((day) => day.date)).toEqual([
      "2026-09-24",
      "2026-09-25",
      "2026-09-26",
      "2026-09-27",
      "2026-09-28",
      "2026-09-29",
      "2026-09-30",
    ]);
    expect(page.data.dateChips[0]).toMatchObject({ label: "今天", active: false });
    expect(page.data.dateChips[1]).toMatchObject({ label: "明天", active: true });
    expect(calendarRequests.shift()?.url).toContain("startDate=2026-09-24&endDate=2026-09-30");
    clickDate("2026-09-26");
    page.swipeStart({ touches: [{ clientX: 300, clientY: 200 }] });
    page.swipeEnd({ changedTouches: [{ clientX: 80, clientY: 205 }] });
    expect(page.data.selectedDate).toBe("2026-09-26");
    expect(requests.some((request) => request.url.includes("/api/v1/daily/2026-09-26"))).toBe(true);
  });

  it("历史日期仍可通过日历查看，但首页日期条和上一天不会回到过去", async () => {
    vi.stubGlobal("FIVE_MINIPROGRAM_DESIGN_PREVIEW", false);
    open({ fortuneDate: "2026-09-23" });
    await deliver(dailyContentFixture("2026-09-23"));
    expect(page.data.dateChips).toEqual([]);
    const context = calendarRequests.shift();
    const url = new URL(context!.url);
    const summary = publicCalendarFixture(
      url.searchParams.get("startDate")!,
      url.searchParams.get("endDate")!,
    );
    summary.requestContext.civilDate = "2026-09-24";
    context?.success({
      statusCode: 200,
      data: summary,
      header: { "Cache-Control": "public, max-age=0, s-maxage=60, must-revalidate" },
    });
    await vi.advanceTimersByTimeAsync(0);
    expect(page.data.dateChips[0]?.date).toBe("2026-09-24");
    expect(page.data.dateChips.every((day) => day.date >= "2026-09-24")).toBe(true);
    expect(calendarRequests.shift()?.url).toContain("startDate=2026-09-24&endDate=2026-09-30");
    page.swipeStart({ touches: [{ clientX: 80, clientY: 200 }] });
    page.swipeEnd({ changedTouches: [{ clientX: 300, clientY: 205 }] });
    expect(page.data.selectedDate).toBe("2026-09-23");
    expect(requests).toHaveLength(0);
    page.switchScreen({ currentTarget: { dataset: { screen: "calendar" } } });
    expect(page.data.calendarCells.find((day) => day.date === "2026-09-23")?.disabled).toBe(false);
  });

  it("首页整屏横滑可连续浏览日期条，纵向滚动和日历手势不切日", async () => {
    vi.stubGlobal("FIVE_MINIPROGRAM_DESIGN_PREVIEW", false);
    open({});
    requests.shift()?.success({
      statusCode: 200,
      data: {
        content: dailyContentFixture("2026-09-24"),
        publicContentContext: {
          servedFortuneDate: "2026-09-24",
          advancedFromCivilDate: false,
        },
        requestContext: {
          civilDate: "2026-09-24",
          shichen: "午",
          crossedDayBoundary: false,
        },
      },
      header: { "Cache-Control": "public, max-age=0, s-maxage=60, must-revalidate" },
    });
    await vi.advanceTimersByTimeAsync(0);
    expect(requests[0]?.url).toContain("/api/v1/daily/2026-09-25");
    await deliver(dailyContentFixture("2026-09-25"));
    scroll.mockClear();
    const swipe = (startX: number, startY: number, endX: number, endY: number) => {
      page.swipeStart({ touches: [{ clientX: startX, clientY: startY }] });
      page.swipeEnd({ changedTouches: [{ clientX: endX, clientY: endY }] });
    };
    swipe(60, 200, 280, 202);
    swipe(280, 200, 100, 370);
    expect(page.data.selectedDate).toBe("2026-09-24");
    expect(requests).toHaveLength(0);

    swipe(300, 200, 80, 205);
    expect(page.data).toMatchObject({
      selectedDate: "2026-09-25",
      status: "ready",
      swipeDirection: "next",
    });
    expect(requests).toHaveLength(0);
    expect(scroll).not.toHaveBeenCalled();
    swipe(300, 200, 80, 205);
    expect(requests[0]?.url).toContain("/api/v1/daily/2026-09-26");
    await deliver(dailyContentFixture("2026-09-26"));
    expect(page.data).toMatchObject({
      selectedDate: "2026-09-26",
      status: "ready",
      swipeDirection: "next",
    });

    page.switchScreen({ currentTarget: { dataset: { screen: "calendar" } } });
    swipe(50, 200, 300, 205);
    expect(page.data.selectedDate).toBe("2026-09-26");
    page.switchScreen({ currentTarget: { dataset: { screen: "home" } } });
    scroll.mockClear();
    swipe(50, 200, 300, 205);
    expect(page.data.selectedDate).toBe("2026-09-25");
    swipe(50, 200, 300, 205);
    expect(page.data).toMatchObject({
      selectedDate: "2026-09-24",
      status: "ready",
      swipeDirection: "previous",
    });
    expect(requests).toHaveLength(0);
    expect(scroll).not.toHaveBeenCalled();

    page.onHide();
    page.onShow();
    expect(requests[0]?.url).toContain("/api/v1/daily/2026-09-24");
    await deliver(dailyContentFixture("2026-09-24"));
    expect(requests[0]?.url).toContain("/api/v1/daily/2026-09-25");
  });

  it("keeps dates without public outfits on the calendar instead of opening an error page", async () => {
    open({ fortuneDate: "2026-09-16" });
    await deliver(dailyContentFixture("2026-09-16"));
    calendarRequests.shift()?.success({
      statusCode: 200,
      data: publicCalendarFixture(),
      header: { "Cache-Control": "public, max-age=0, s-maxage=60, must-revalidate" },
    });
    await vi.advanceTimersByTimeAsync(0);
    page.switchScreen({ currentTarget: { dataset: { screen: "calendar" } } });
    clickDate("2026-09-19");
    expect(page.data).toMatchObject({ screenName: "calendar", selectedDate: "2026-09-16" });
    expect(requests).toHaveLength(0);
    expect(toast).toHaveBeenCalledWith({
      title: "该日期暂未开放穿搭，请选择未来30日内的日期",
      icon: "none",
    });
  });

  it("切月后的旧摘要和隐藏后的结果都不能覆盖新的月份", async () => {
    open({ fortuneDate: "2026-09-16" });
    await deliver(dailyContentFixture("2026-09-16"));
    calendarRequests = [];
    page.switchScreen({ currentTarget: { dataset: { screen: "calendar" } } });
    const old = calendarRequests.shift();
    page.shiftMonth({ currentTarget: { dataset: { delta: "1" } } });
    const latest = calendarRequests.shift();
    const response = (request: PendingRequest | undefined, element: "water" | "wood") => {
      if (!request) throw Error("Missing calendar request");
      const url = new URL(request.url);
      request.success({
        statusCode: 200,
        data: publicCalendarFixture(
          url.searchParams.get("startDate")!,
          url.searchParams.get("endDate")!,
          element,
        ),
        header: { "Cache-Control": "public, max-age=0, s-maxage=60, must-revalidate" },
      });
    };
    response(latest, "water");
    await vi.advanceTimersByTimeAsync(0);
    response(old, "wood");
    await vi.advanceTimersByTimeAsync(0);
    expect(page.data.calendarCells.find((c) => c.date === "2026-10-15")?.element).toBe("水");
    page.shiftMonth({ currentTarget: { dataset: { delta: "1" } } });
    const hidden = calendarRequests.shift();
    page.onHide();
    response(hidden, "wood");
    await vi.advanceTimersByTimeAsync(0);
    expect(page.data.calendarCells.every((c) => c.element === "")).toBe(true);
  });

  it("当前内容跨月刷新后更新月份，浏览其他月份时不强制跳回", async () => {
    open({});
    const respond = async (date: string) => {
      const index = requests.findIndex((pending) => pending.url.endsWith("/api/v1/today"));
      const request = index < 0 ? undefined : requests.splice(index, 1)[0];
      if (!request) throw Error("Missing today request");
      request.success({
        statusCode: 200,
        data: {
          content: dailyContentFixture(date),
          publicContentContext: { servedFortuneDate: date, advancedFromCivilDate: false },
          requestContext: { civilDate: date, shichen: "午", crossedDayBoundary: false },
        },
        header: { "Cache-Control": "public, max-age=0, s-maxage=60, must-revalidate" },
      });
      await vi.advanceTimersByTimeAsync(0);
    };
    await respond("2026-08-31");
    expect(page.data.month).toBe("2026-08");
    page.onPullDownRefresh();
    await respond("2026-09-01");
    expect(page.data.month).toBe("2026-09");
    page.switchScreen({ currentTarget: { dataset: { screen: "calendar" } } });
    page.shiftMonth({ currentTarget: { dataset: { delta: "1" } } });
    page.onPullDownRefresh();
    await respond("2026-09-02");
    expect(page.data.month).toBe("2026-10");
  });

  it("正常内容隐藏立刻清空图文，旧请求不能覆盖重新进入后的新版本", async () => {
    open({ fortuneDate: "2026-08-07" });
    const old = requests.shift();
    page.onHide();
    page.onShow();
    await deliver(dailyContentFixture("2026-08-07", "new-version"));
    await deliver(dailyContentFixture("2026-08-07", "old-version"), 200, old);
    expect(page.data.view?.version).toBe("new-version");
    page.onHide();
    expect(page.data).toMatchObject({
      status: "loading",
      view: null,
      homeTiers: [],
      heroColors: [],
      activeLook: null,
    });
  });

  it("真实刷新保留look身份，出错立即清空且不再分享旧内容", async () => {
    open({ fortuneDate: "2026-08-07" });
    await deliver(dailyContentFixture());
    page.selectLook({ currentTarget: { dataset: { lookid: "look-alternate" } } });
    page.onPullDownRefresh();
    expect(page.data.view).toBeNull();
    const next = dailyContentFixture("2026-08-07", "new-version");
    next.looks.reverse();
    next.outfitFormulas.reverse();
    await deliver(next);
    expect(page.data.activeLookId).toBe("look-alternate");
    expect(page.data.activeFormula?.formulaId).toBe("formula-dual");
    page.onPullDownRefresh();
    await deliver(next, 503);
    expect(page.data).toMatchObject({
      status: "error",
      view: null,
      activeLook: null,
      heroColors: [],
    });
    expect(page.onShareAppMessage().path).toBe("/pages/today/index");
  });
});

describe("频道导航与偏好保存", () => {
  it("男装分享进入后，日期加载、预取、缓存回流与刷新保留频道", async () => {
    vi.stubGlobal("FIVE_MINIPROGRAM_DESIGN_PREVIEW", false);
    open({ fortuneDate: "2026-09-24", audience: "men" });
    await deliver(channelContent("2026-09-24", "men"));
    expect(page.data).toMatchObject({ audience: "men", audienceExplicit: true });
    const calendar = calendarRequests.shift()!;
    const range = new URL(calendar.url).searchParams;
    const summary = publicCalendarFixture(range.get("startDate")!, range.get("endDate")!);
    summary.requestContext.civilDate = "2026-09-24";
    calendar.success({
      statusCode: 200,
      data: summary,
      header: { "Cache-Control": "public, max-age=0, s-maxage=60, must-revalidate" },
    });
    await vi.advanceTimersByTimeAsync(0);

    clickDate("2026-09-25");
    expect(requests[0]?.url).toContain("/daily/2026-09-25?channelId=organic&audience=men");
    await deliver(channelContent("2026-09-25", "men"));
    expect(requests[0]?.url).toContain("/daily/2026-09-24?channelId=organic&audience=men");
    await deliver(channelContent("2026-09-24", "men"));

    clickDate("2026-09-24");
    expect(requests).toHaveLength(0);
    expect(page.data).toMatchObject({
      status: "ready",
      audience: "men",
      view: { date: "2026-09-24", audience: "men" },
    });
    await vi.advanceTimersByTimeAsync(60_000);
    expect(requests[0]?.url).toContain("/daily/2026-09-24?channelId=organic&audience=men");
    expect(authLogin).not.toHaveBeenCalled();
  });

  it.each(["women", "men"] as const)(
    "手动选择%s后回今天保留频道并拒绝旧日期的晚到响应",
    async (audience) => {
      vi.stubGlobal("FIVE_MINIPROGRAM_DESIGN_PREVIEW", false);
      open({ fortuneDate: "2026-09-24" });
      await deliver(dailyContentFixture("2026-09-24"));
      page.switchAudience({ currentTarget: { dataset: { audience } } });
      const old = requests.shift();
      page.goToday();
      expect(requests[0]?.url).toBe(`https://api.five.test/api/v1/today?audience=${audience}`);
      await deliver(channelContent("2026-09-25", audience));
      await deliver(channelContent("2026-09-24", audience), 200, old);
      expect(page.data).toMatchObject({
        status: "ready",
        selectedDate: "2026-09-25",
        audience,
        view: { date: "2026-09-25", audience },
      });
      expect(authLogin).not.toHaveBeenCalled();
    },
  );

  it.each(["GET", "PUT"] as const)(
    "保存男装时%s延迟期间切换频道，仍保存并提示点击时的男装",
    async (delayedMethod) => {
      vi.stubGlobal("FIVE_MINIPROGRAM_DESIGN_PREVIEW", false);
      await getWechatAuthSession().login();
      const profile: components["schemas"]["UserProfileResponse"] = {
        profile: {
          id: "00000000-0000-4000-8000-000000000001",
          nickname: "原称呼",
          avatarDataUrl: null,
          preferences: { audience: "women", scenes: ["commute"] },
          status: "active",
          revision: 3,
          createdAt: "2026-09-11T04:00:00Z",
          lastLoginAt: "2026-09-11T04:00:00Z",
          deletionRequestedAt: null,
        },
        audienceOptions: ["all", "women", "men"].map((audience) => ({
          audience: audience as components["schemas"]["UserAudience"],
          enabled: true,
          message: "",
        })),
      };
      let resolveDelayed!: (value: { status: number; data: typeof profile }) => void;
      const delayed = new Promise<{ status: number; data: typeof profile }>((resolve) => {
        resolveDelayed = resolve;
      });
      authRequest.mockClear().mockImplementation((request) => {
        if (request.path === "/api/v1/me/profile")
          return request.method === delayedMethod
            ? delayed
            : Promise.resolve({ status: 200, data: profile });
        return Promise.resolve({ status: 200, data: authIdentity });
      });
      open({ fortuneDate: "2026-09-24", audience: "men" });
      await deliver(channelContent("2026-09-24", "men"));
      page.saveAudience();
      await vi.advanceTimersByTimeAsync(0);
      expect(page.data.audienceSaving).toBe(true);
      page.switchAudience({ currentTarget: { dataset: { audience: "women" } } });
      await deliver(channelContent("2026-09-24", "women"));
      resolveDelayed({ status: 200, data: profile });
      await vi.advanceTimersByTimeAsync(0);

      expect(authRequest).toHaveBeenCalledWith(
        expect.objectContaining({
          path: "/api/v1/me/profile",
          method: "PUT",
          data: {
            revision: 3,
            nickname: "原称呼",
            preferences: { audience: "men", scenes: ["commute"] },
          },
        }),
      );
      expect(page.data).toMatchObject({
        audience: "women",
        audienceSaving: false,
        audienceMessage: "已保存“男装”偏好，之后会优先按这个频道排列。",
      });
    },
  );
});

describe("首次使用与分享入口", () => {
  it("首页横幅可关闭并打开添加指引", async () => {
    getStorage.mockReturnValue(true);
    open({});
    await deliver(dailyContentFixture());
    expect(page.data.addBannerVisible).toBe(true);
    page.dismissAddBanner();
    expect(page.data.addBannerVisible).toBe(false);
    page.openAddGuide();
    expect(page.data.addBannerVisible).toBe(false);
    expect(navigate).toHaveBeenCalledWith({ url: "/pages/today/index?guide=add" });
  });

  it("添加指引从第四步开始，避免重复介绍正文", async () => {
    getStorage.mockReturnValue(true);
    open({ guide: "add" });
    await deliver(dailyContentFixture());
    expect(page.data.addBannerVisible).toBe(true);
    expect(page.data.introOpen).toBe(true);
    expect(page.data.introStep).toBe(3);
    page.measureIntro = vi.fn();
    page.nextIntro();
    expect(page.data.introOpen).toBe(true);
    expect(page.data.introStep).toBe(4);
    page.nextIntro();
    expect(page.data.introOpen).toBe(false);
  });

  it("旧版引导完成标记不会跳过当前版本", async () => {
    getStorage.mockImplementation((key: string) => key === "five-intro-v2");
    open({});
    await deliver(dailyContentFixture());
    expect(getStorage).toHaveBeenCalledWith("five-intro-v4");
    expect(page.data.introOpen).toBe(true);
  });

  it("首次可读才展示，跳过记录标记，重进与分享落地不拦截", async () => {
    getStorage.mockReturnValue(false);
    open({});
    expect(page.data.introOpen).toBe(false);
    await deliver(dailyContentFixture());
    expect(page.data.introOpen).toBe(true);
    page.finishIntro({ detail: { add: false } });
    expect(page.data.introOpen).toBe(false);
    expect(setStorage).toHaveBeenCalledWith("five-intro-v4", true);
    expect(setStorage).toHaveBeenCalledWith("five-intro-points-v1", true);
    page.onUnload();
    requests = [];
    getStorage.mockReturnValue(true);
    open({});
    await deliver(dailyContentFixture());
    expect(page.data.introOpen).toBe(false);
    page.onUnload();
    requests = [];
    getStorage.mockReturnValue(false);
    open({ fortuneDate: dailyContentFixture().fortuneDate });
    await deliver(dailyContentFixture());
    expect(page.data.introOpen).toBe(false);
    expect(page.onShareAppMessage().path).toContain("/pages/today/index?fortuneDate=");
  });
  it("朋友圈单页保持匿名且不展示首次引导", async () => {
    getStorage.mockReturnValue(false);
    Object.assign(wx, {
      getLaunchOptionsSync: () => ({ scene: 1154 }),
      getEnterOptionsSync: () => ({ scene: 1154 }),
    });
    open({});
    await deliver(dailyContentFixture());
    expect(page.data.introOpen).toBe(false);
    expect(page.data.readable).toBe(true);
    expect(authLogin).not.toHaveBeenCalled();
  });
});
