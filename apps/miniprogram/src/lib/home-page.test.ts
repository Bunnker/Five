import { publicCalendarFixture } from "../../../web/src/test-fixtures/public-calendar";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { dailyContentFixture } from "../../../web/src/test-fixtures/daily-content";
import type { DailyContent, ViewState } from "./content";
import type { GallerySelection } from "./gallery";
import type { HomeDateCell, HomeTier } from "./home-model";
import { registerHomePage } from "./home-page";
import { WechatAuthSession, type WechatAuthPorts } from "./wechat-auth";
import { getWechatAuthSession } from "./wechat-auth-wx";
import { registerPersonalPage } from "./personal-page";
import type { components } from "@five/api-contract";
import { OUTFIT_PREFERENCE_CONFIRMATION_VERSION } from "@five/api-contract/user-account";
import { readFileSync } from "node:fs";

vi.mock("../config", () => ({
  apiOrigin: "https://api.five.test",
  development: true,
  healingTabVisible: false,
}));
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
      homeSection: "elements" | "fortune";
      activeZodiacAnchor: string;
      paletteTitle: string;
      accessLabel: string;
      datePolicy: string;
      authMessage: string;
      audience: components["schemas"]["UserAudience"];
      outfitAudienceLabel: string;
      showTodayOutfits: boolean;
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
  switchHomeSection: (event: Click) => void;
  jumpToZodiac: (event: Click) => void;
  backToZodiacIndex: () => void;
  openHealing: (event: Click) => void;
  shiftMonth: (event: Click) => void;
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
  openShare: () => void;
  openMine: () => void;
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
const authIdentity = {
  expiresAt: "2026-09-18T04:00:00Z",
  user: { id: "11111111-1111-4111-8111-111111111111" },
};

function restoreAccountWithPreference(audience: "women" | "men", confirmed = false) {
  const previousRequest = authRequest.getMockImplementation();
  authRequest.mockImplementation(async (request) => {
    if (request.path !== "/api/v1/me/profile")
      return previousRequest?.(request) ?? { status: 200, data: authIdentity };
    return {
      status: 200,
      data: {
        profile: {
          id: authIdentity.user.id,
          revision: 1,
          nickname: "微信用户",
          avatarDataUrl: null,
          preferences: {
            audience,
            scenes: [],
            ...(confirmed
              ? { audienceConfirmationVersion: OUTFIT_PREFERENCE_CONFIRMATION_VERSION }
              : {}),
          },
          status: "active",
          createdAt: "2026-09-01T04:00:00Z",
          lastLoginAt: "2026-09-11T04:00:00Z",
          deletionRequestedAt: null,
        },
        audienceOptions: ["all", "women", "men"].map((option) => ({
          audience: option,
          enabled: option !== "all",
          message: "",
        })),
      },
    };
  });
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
}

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
    zodiacReadings: {
      algorithmVersion: "daily-zodiac-reading-v1",
      items: (
        ["鼠", "牛", "虎", "兔", "龙", "蛇", "马", "羊", "猴", "鸡", "狗", "猪"] as const
      ).map((name) => ({
        name,
        iconKey: `zodiac-${name}`,
        headline: "稳步而行",
        summary: `${date}的${name}生肖公共解读。`,
        action: "把今天要办的事情逐项做好。",
        reminder: "留一点调整空间。",
      })),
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
  it("fortune shares default to the fortune poster and route cards back to the selected section", async () => {
    open({ fortuneDate: "2026-08-07", kind: "fortune", homeSection: "fortune" });
    await deliver(publicDailyContent());
    expect(page.data.homeSection).toBe("fortune");
    page.openShare();
    expect(navigate).toHaveBeenLastCalledWith({
      url: expect.stringContaining("/pages/share/index?fortuneDate=2026-08-07"),
    });
    expect(navigate.mock.calls.at(-1)![0].url).toContain("kind=fortune");
    expect(page.onShareAppMessage().path).toContain("homeSection=fortune");
    expect(page.onShareAppMessage().title).toContain("每日运势");
    expect(page.onShareTimeline().query).toContain("kind=fortune");
    page.switchHomeSection({ currentTarget: { dataset: { section: "elements" } } });
    expect(page.onShareAppMessage().path).not.toContain("kind=fortune");
  });

  it("a fortune mini-program code selects its section without changing the code's date", () => {
    open({ scene: "20260807." + "a".repeat(20) + "f" });
    expect(page.data.homeSection).toBe("fortune");
    expect(page.data.selectedDate).toBe("2026-08-07");
    expect(requests[0]?.url).toContain("mini-program-poster-entries");
  });

  it.each(["点回分享日期", "运势加载中切换专区"])(
    "%s时，公共运势的女装图不会进入男装账号的穿搭列表",
    async (action) => {
      const date = "2026-11-30";
      const men = channelContent(date, "men");
      await getWechatAuthSession().login();
      authRequest.mockResolvedValue({
        status: 200,
        data: {
          fortuneDate: date,
          contentVersion: men.versions.contentVersion,
          preferences: { audience: "men", scenes: [] },
          looks: men.looks,
          availableCount: 3,
          targetCount: 3,
          status: "ready",
          message: "",
          excluded: [],
        },
      });
      open({ fortuneDate: date, kind: "fortune" });
      if (action === "运势加载中切换专区")
        page.switchHomeSection({ currentTarget: { dataset: { section: "elements" } } });
      await deliver(channelContent(date, "women"));
      if (action === "点回分享日期") {
        const calendar = calendarRequests.shift()!;
        const range = new URL(calendar.url).searchParams;
        const summary = publicCalendarFixture(range.get("startDate")!, range.get("endDate")!);
        summary.requestContext.civilDate = date;
        calendar.success({
          statusCode: 200,
          data: summary,
          header: { "Cache-Control": "public, s-maxage=60" },
        });
        await vi.advanceTimersByTimeAsync(0);
        // Refresh the public fortune with the calendar's civil date available for caching.
        await vi.advanceTimersByTimeAsync(60_000);
        const refresh = requests.find((r) => new URL(r.url).pathname.endsWith(date));
        expect(refresh).toBeDefined();
        requests = requests.filter((r) => r !== refresh);
        await deliver(channelContent(date, "women"), 200, refresh);
        clickDate(date);
        page.switchHomeSection({ currentTarget: { dataset: { section: "elements" } } });
      }
      for (const audience of ["women", "men"] as const) {
        const pending = requests.find(
          (r) => new URL(r.url).pathname.endsWith(date) && r.url.includes("audience=" + audience),
        );
        expect(pending, "应重新按账号读取当天穿搭").toBeDefined();
        requests = requests.filter((r) => r !== pending);
        await deliver(channelContent(date, audience), 200, pending);
      }
      expect(page.data.view?.looks.map((look) => look.audience.code)).toEqual(
        Array(3).fill("adult_men"),
      );
    },
  );
  it("顶部专区切换共用所选日期和内容，切日及日历往返保持运势专区", async () => {
    open({ fortuneDate: "2026-08-07" });
    await deliver(publicDailyContent());
    expect(page.data.homeSection).toBe("elements");
    const requestCount = requests.length;
    page.switchHomeSection({ currentTarget: { dataset: { section: "fortune" } } });
    expect(page.data.homeSection).toBe("fortune");
    expect(page.data.selectedDate).toBe("2026-08-07");
    expect(requests).toHaveLength(requestCount);
    expect(page.data.view?.publicDaily?.zodiacReadings?.items).toHaveLength(12);

    clickDate("2026-08-08");
    expect(page.data.homeSection).toBe("fortune");
    expect(page.data.view).toBeNull();
    await deliver(publicDailyContent("2026-08-08"), 200, requests.pop());
    expect(page.data.view?.date).toBe("2026-08-08");
    expect(page.data.view?.publicDaily?.zodiacReadings?.items[0]?.summary).toContain("2026-08-08");
    page.switchScreen({ currentTarget: { dataset: { screen: "calendar" } } });
    clickDate("2026-08-09");
    expect(page.data.screenName).toBe("home");
    expect(page.data.homeSection).toBe("fortune");
    await deliver(publicDailyContent("2026-08-09"), 404, requests.pop());
    expect(page.data.status).toBe("error");
    expect(page.data.view).toBeNull();
    expect(page.data.homeSection).toBe("fortune");
  });

  it("生肖索引只定位当前有效解读，返回索引不接受任意选择器", async () => {
    open({ fortuneDate: "2026-08-07" });
    await deliver(publicDailyContent());
    page.jumpToZodiac({ currentTarget: { dataset: { anchor: "zodiac-reading-rat" } } });
    expect(scroll).not.toHaveBeenCalled();
    page.switchHomeSection({ currentTarget: { dataset: { section: "fortune" } } });
    scroll.mockClear();
    page.jumpToZodiac({ currentTarget: { dataset: { anchor: "#outfits, .fh-page" } } });
    expect(scroll).not.toHaveBeenCalled();
    page.jumpToZodiac({ currentTarget: { dataset: { anchor: "zodiac-reading-rat" } } });
    expect(scroll).toHaveBeenLastCalledWith({
      selector: "#zodiac-reading-rat",
      offsetTop: -72,
      duration: 300,
    });
    expect(page.data.activeZodiacAnchor).toBe("zodiac-reading-rat");
    page.backToZodiacIndex();
    expect(scroll).toHaveBeenLastCalledWith({
      selector: "#fortune-zodiac-index",
      offsetTop: -72,
      duration: 300,
    });
    clickDate("2026-08-08");
    scroll.mockClear();
    expect(page.data.activeZodiacAnchor).toBe("");
    page.jumpToZodiac({ currentTarget: { dataset: { anchor: "zodiac-reading-rat" } } });
    page.backToZodiacIndex();
    expect(scroll).not.toHaveBeenCalled();
  });

  it("设计预览切换日期保持运势专区，旧快照不补十二生肖示例", async () => {
    open({ designPreview: "1", homeSection: "fortune" });
    clickDate("2026-08-10");
    expect(page.data.homeSection).toBe("fortune");
    expect(page.data.selectedDate).toBe("2026-08-10");
    page.onUnload();
    open({ fortuneDate: "2026-08-07", homeSection: "fortune" });
    const legacy = publicDailyContent();
    delete legacy.publicDaily!.zodiacReadings;
    await deliver(legacy);
    expect(page.data.homeSection).toBe("fortune");
    expect(page.data.view?.publicDaily?.zodiacReadings).toBeNull();
    expect(page.data.view?.publicDaily?.numbers.values).toHaveLength(3);
  });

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
    expect(getWechatAuthSession().state.phase).toBe("anonymous");
    expect(page.data.readable).toBe(true);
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
    expect(getWechatAuthSession().state.phase).toBe("authenticated");
    expect(JSON.stringify(page.data)).not.toContain(authToken);
    await getWechatAuthSession().logout();
    page.onHide();
    page.onShow();
    await vi.advanceTimersByTimeAsync(0);
    expect(getWechatAuthSession().state.phase).toBe("anonymous");
    expect(modal).not.toHaveBeenCalled();
    expect(authLogin).not.toHaveBeenCalled();
  });

  it("已有男装偏好和会话的旧账号会收到一次版本确认提示", async () => {
    getStorage.mockReturnValue(true);
    restoreAccountWithPreference("men");
    open({});
    await deliver(dailyContentFixture(), 404);
    expect(requests[0]?.url).toContain("audience=men");
    await deliver(dailyContentFixture(), 404);
    expect(navigate).toHaveBeenCalledWith(
      expect.objectContaining({ url: "/pages/profile/index?section=outfit-setup" }),
    );
    page.onHide();
    page.onShow();
    const nextToday = requests.findLast((item) => new URL(item.url).pathname === "/api/v1/today");
    await deliver(dailyContentFixture(), 404, nextToday);
    await deliver(dailyContentFixture(), 404, requests.pop());
    expect(navigate).toHaveBeenCalledTimes(1);
    expect(authLogin).not.toHaveBeenCalled();
  });

  it("首页首次使用指南先完成，然后提醒旧已选账号确认", async () => {
    getStorage.mockReturnValue(null);
    restoreAccountWithPreference("women");
    open({});
    await deliver(dailyContentFixture());
    expect(page.data.introOpen).toBe(true);
    expect(navigate).not.toHaveBeenCalled();
    page.finishIntro({ detail: { add: false } });
    await vi.advanceTimersByTimeAsync(0);
    expect(navigate).toHaveBeenCalledWith(
      expect.objectContaining({ url: "/pages/profile/index?section=outfit-setup" }),
    );
  });

  it("账号已确认当前版本时，恢复会话不再提醒", async () => {
    getStorage.mockReturnValue(true);
    restoreAccountWithPreference("women", true);
    open({});
    await deliver(dailyContentFixture());
    expect(authRequest.mock.calls.some(([request]) => request.path === "/api/v1/me/profile")).toBe(
      true,
    );
    expect(navigate).not.toHaveBeenCalled();
    expect(authLogin).not.toHaveBeenCalled();
  });

  it("普通分享落地不会插入版本确认", async () => {
    getStorage.mockReturnValue(true);
    restoreAccountWithPreference("women");
    open({ fortuneDate: "2026-08-07", audience: "men" });
    await deliver(channelContent("2026-08-07", "men"));
    expect(authRequest.mock.calls.some(([request]) => request.path === "/api/v1/me/profile")).toBe(
      false,
    );
    expect(page.data.view?.audience).toBe("men");
    expect(navigate).not.toHaveBeenCalled();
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
    expect(getWechatAuthSession().state.phase).toBe("anonymous");
    expect(page.data.readable).toBe(true);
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
    expect(getWechatAuthSession().state.phase).toBe("unverified");
    expect(page.data.readable).toBe(true);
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

  it("全部已知日期显示日五行，明天与后天已有样例直接可读", () => {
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
    expect(page.data.dateChips[1]).toMatchObject({ element: "土", access: "free" });
    expect(page.data.dateChips[2]).toMatchObject({ element: "火", access: "free" });
    expect(page.data.dateChips[5]).toMatchObject({ element: "金", access: "preparing" });
    expect(
      page.data.calendarCells
        .filter((cell) => cell.disabled)
        .every((cell) => !cell.element && !cell.statusText),
    ).toBe(true);
    page.swipeStart({ touches: [{ clientX: 300, clientY: 200 }] });
    page.swipeEnd({ changedTouches: [{ clientX: 80, clientY: 205 }] });
    expect(page.data).toMatchObject({
      selectedDate: "2026-08-10",
      paletteTitle: "明日宜穿",
      readable: true,
      accessLabel: "可查看",
      datePolicy: "静态样例 · 可直接查看已准备内容",
    });
    expect(page.data.view?.tiers[0].elementLabel).toBe("金");
    expect(page.data.view?.looks).toEqual([]);
  });

  it("后天可直接查看运势，准备中日期清空上一日图文与解读", () => {
    open({ designPreview: "1", homeSection: "fortune" });
    clickDate("2026-08-11");
    expect(page.data).toMatchObject({
      access: "free",
      readable: true,
      homeSection: "fortune",
      selectedDate: "2026-08-11",
      view: { date: "2026-08-11" },
    });
    expect(page.data.view?.publicDaily?.zodiacReadings?.items).toHaveLength(12);
    clickDate("2026-08-14");
    expect(page.data).toMatchObject({
      homeSection: "fortune",
      access: "preparing",
      view: null,
      readable: false,
      heroColors: [],
      homeTiers: [],
      activeLook: null,
    });
    expect(page.onShareAppMessage().path).toBe("/pages/today/index");
  });

  it("月历直接打开已有样例，未知样例不回落旧正文且保留运势专区", () => {
    open({ designPreview: "1", homeSection: "fortune" });
    page.switchScreen({ currentTarget: { dataset: { screen: "calendar" } } });
    expect(page.data.calendarCells.find((cell) => cell.date === "2026-08-11")).toMatchObject({
      element: "火",
      statusText: "火",
      access: "free",
    });
    clickDate("2026-08-11");
    expect(page.data).toMatchObject({
      screenName: "home",
      homeSection: "fortune",
      selectedDate: "2026-08-11",
      access: "free",
      readable: true,
      view: { date: "2026-08-11" },
    });
    clickDate("2030-01-01");
    expect(page.data).toMatchObject({
      homeSection: "fortune",
      selectedDate: "2030-01-01",
      access: "unavailable",
      readable: false,
      heroColors: [],
      view: null,
    });
    clickDate("2026-08-09");
    expect(page.data).toMatchObject({ access: "free", readable: true, homeSection: "fortune" });
  });

  it("横滑到后天直接展示已有样例，不要求会员或中午开放", () => {
    open();
    clickDate("2026-08-10");
    expect(page.data).toMatchObject({ access: "free", readable: true });
    page.swipeStart({ touches: [{ clientX: 300, clientY: 200 }] });
    page.swipeEnd({ changedTouches: [{ clientX: 80, clientY: 205 }] });
    expect(page.data).toMatchObject({
      selectedDate: "2026-08-11",
      access: "free",
      readable: true,
      view: { date: "2026-08-11" },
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
    clickDate("2026-08-11");
    expect(page.data).toMatchObject({ readable: true });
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
    clickDate("2026-08-14");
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
          tempFilePath: new URL(options.url).pathname.endsWith("/friend")
            ? "tmp/b-friend.png"
            : "tmp/b-square.png",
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

  it("正常构建忽略设计预览参数，七日条与月历点击后查询真实日期", async () => {
    vi.stubGlobal("FIVE_MINIPROGRAM_DESIGN_PREVIEW", false);
    open({ designPreview: "1", fortuneDate: "2026-08-07" });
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
    expect(page.data).toMatchObject({ selectedDate: "2026-08-11", view: null });
    expect(requests[0]?.url).toBe(
      "https://api.five.test/api/v1/daily/2026-08-11?channelId=organic&audience=women",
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
    expect(pending?.url).toBe("https://api.five.test/api/v1/today?audience=women");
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
      const index = requests.findIndex(
        (pending) => new URL(pending.url).pathname === "/api/v1/today",
      );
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
  it("首页模板移除频道选择和偏好保存控件", () => {
    const template = readFileSync(new URL("../pages/today/index.wxml", import.meta.url), "utf8");
    expect(template).not.toMatch(/fh-audience|switchAudience|saveAudience|保存为我的偏好/u);
  });

  it("匿名首页只读取女装，且不保存账号偏好", async () => {
    open({ fortuneDate: "2026-09-24" });
    expect(requests[0]?.url).toContain("audience=women");
    await deliver(channelContent("2026-09-24", "women"));
    expect(page.data).toMatchObject({ status: "ready", view: { audience: "women" } });
    expect(authLogin).not.toHaveBeenCalled();
    expect(authRequest.mock.calls.some(([request]) => request.method === "PUT")).toBe(false);
  });

  it("男装账号恢复登录暂时失败时保留配色，恢复后相邻日期都按男装展示", async () => {
    restoreAccountWithPreference("men", true);
    const profileRequest = authRequest.getMockImplementation()!;
    let online = false;
    authRequest.mockImplementation(async (request) => {
      if (request.path === "/api/v1/auth/session" && !online) return { status: 503 };
      if (!request.path.startsWith("/api/v1/me/recommendations/")) return profileRequest(request);
      const content = channelContent(request.path.slice(-10), "men");
      return {
        status: 200,
        data: {
          fortuneDate: content.fortuneDate,
          contentVersion: content.versions.contentVersion,
          preferences: { audience: "men", scenes: [] },
          looks: content.looks,
          availableCount: 3,
          targetCount: 3,
          status: "ready",
          message: "",
          excluded: [],
        },
      };
    });

    open({ fortuneDate: "2026-11-30" });
    await deliver(channelContent("2026-11-30", "women"));
    expect(page.data.view?.looks).toEqual([]);
    expect(page.data.homeTiers).toHaveLength(5);
    expect(page.data.outfitAudienceLabel).toBe("");

    online = true;
    for (const date of ["2026-12-01", "2026-11-30"]) {
      clickDate(date);
      await deliver(channelContent(date, "women"));
      await deliver(channelContent(date, "men"));
      expect(page.data.view?.date).toBe(date);
      expect(page.data.view?.looks.map((look) => look.audience.code)).toEqual(
        Array(3).fill("adult_men"),
      );
    }
  });

  it("普通首页从我的回流时重新读取账号频道", async () => {
    const women = channelContent("2026-09-24", "women");
    const men = channelContent("2026-09-24", "men");
    let current = women;
    await getWechatAuthSession().login();
    authRequest.mockImplementation(async (request) => ({
      status: 200,
      data: request.path.includes("/me/recommendations/")
        ? {
            fortuneDate: current.fortuneDate,
            contentVersion: current.versions.contentVersion,
            preferences: { audience: current.audience, scenes: [] },
            looks: current.looks,
            availableCount: 3,
            targetCount: 3,
            status: "ready",
            message: "",
            excluded: [],
          }
        : authIdentity,
    }));
    open({ fortuneDate: "2026-09-24" });
    await deliver(women);
    expect(page.data.view?.audience).toBe("women");

    page.openMine();
    const mine = new URL(navigate.mock.lastCall![0].url, "https://local.test");
    expect(mine.searchParams.has("audience")).toBe(false);
    page.onHide();
    current = men;
    page.onShow();
    await deliver(women);
    expect(requests[0]?.url).toContain("audience=men");
    await deliver(men);
    expect(page.data.view?.audience).toBe("men");
  });

  it.each([
    { selected: "2026-09-27", served: "2026-09-24", showTodayOutfits: true },
    { selected: "2026-09-25", served: "2026-09-25", showTodayOutfits: false },
  ])(
    "男装缺图显示所选日期，是否返回今日：$showTodayOutfits",
    async ({ selected, served, showTodayOutfits }) => {
      const selectedWomen = channelContent(selected, "women");
      const currentMen = channelContent(served, "men");
      await getWechatAuthSession().login();
      authRequest.mockImplementation(async ({ path }) => {
        if (!path.includes("/me/recommendations/")) return { status: 200, data: authIdentity };
        const available = path.endsWith(served) && selected !== served;
        const content = available ? currentMen : selectedWomen;
        return {
          status: 200,
          data: {
            fortuneDate: content.fortuneDate,
            contentVersion: content.versions.contentVersion,
            preferences: { audience: "men", scenes: [] },
            looks: available ? currentMen.looks : [],
            availableCount: available ? currentMen.looks.length : 0,
            targetCount: 3,
            status: available ? "ready" : "insufficient",
            message: "",
            excluded: [],
          },
        };
      });
      open({ fortuneDate: selected });
      await deliver(selectedWomen);
      expect(requests[0]?.url).toContain("audience=men");
      await deliver(channelContent(selected, "men"), 404);
      const pending = calendarRequests.shift()!;
      const range = new URL(pending.url).searchParams;
      const summary = publicCalendarFixture(range.get("startDate")!, range.get("endDate")!);
      summary.requestContext.civilDate = "2026-09-24";
      summary.publicContentContext.servedFortuneDate = served;
      pending.success({
        statusCode: 200,
        data: summary,
        header: { "Cache-Control": "public, max-age=0, s-maxage=60, must-revalidate" },
      });
      await vi.advanceTimersByTimeAsync(0);
      expect(page.data).toMatchObject({
        outfitAudienceLabel: "男装",
        showTodayOutfits,
        view: { date: selected, audience: "men", looks: [] },
      });
      if (showTodayOutfits) {
        const template = readFileSync(
          new URL("../pages/today/index.wxml", import.meta.url),
          "utf8",
        );
        expect(template).toContain(
          'wx:if="{{showTodayOutfits}}" class="fh-back-today" bindtap="goToday"',
        );
        page.goToday();
        expect(new URL(requests[0]!.url).pathname).toBe("/api/v1/today");
        await deliver(channelContent(served, "women"));
        expect(requests[0]?.url).toContain("/api/v1/today?audience=men");
        await deliver(currentMen);
        expect(page.data).toMatchObject({
          showTodayOutfits: false,
          view: { date: served, audience: "men" },
        });
        expect(page.data.view?.looks).toHaveLength(3);
      }
    },
  );

  it("账号偏好暂不可读时，空态不使用默认女装名称", async () => {
    await getWechatAuthSession().login();
    authRequest.mockImplementation(async ({ path }) =>
      path.includes("/me/recommendations/") ? { status: 503 } : { status: 200, data: authIdentity },
    );
    open({ fortuneDate: "2026-09-27" });
    await deliver(channelContent("2026-09-27", "women"));
    expect(page.data).toMatchObject({
      outfitAudienceLabel: "",
      view: { date: "2026-09-27", looks: [] },
    });
    expect(page.data.view?.notice).toContain("偏好暂时无法加载");
  });

  it.each([
    { authenticated: false, target: "home" },
    { authenticated: false, target: "calendar" },
    { authenticated: true, target: "home" },
    { authenticated: true, target: "calendar" },
  ] as const)(
    "男装分享经我的返回$target保留频道（已存女装偏好：$authenticated）",
    async ({ authenticated, target }) => {
      vi.stubGlobal("FIVE_MINIPROGRAM_DESIGN_PREVIEW", false);
      const women = channelContent("2026-09-24", "women");
      const savedPreference = { audience: "women", scenes: ["commute"] };
      if (authenticated) {
        await getWechatAuthSession().login();
        authRequest.mockImplementation((request) =>
          Promise.resolve({
            status: 200,
            data: request.path.includes("/me/recommendations/")
              ? {
                  fortuneDate: women.fortuneDate,
                  contentVersion: women.versions.contentVersion,
                  preferences: savedPreference,
                  looks: women.looks,
                  availableCount: 3,
                  targetCount: 3,
                  status: "ready",
                  message: "",
                  excluded: [],
                }
              : authIdentity,
          }),
        );
      }
      open({ fortuneDate: "2026-09-24", audience: "men" });
      await deliver(channelContent("2026-09-24", "men"));
      page.openMine();
      const mine = new URL(navigate.mock.lastCall![0].url, "https://local.test");
      expect(mine.searchParams.get("audience")).toBe("men");
      expect(mine.searchParams.get("fortuneDate")).toBe("2026-09-24");
      const originalHome = page;
      originalHome.onHide();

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
      const returned = new URL(vi.mocked(wx.reLaunch).mock.lastCall![0]!.url, "https://local.test");
      expect(returned.searchParams.get("audience")).toBe("men");
      expect(returned.searchParams.get("section")).toBe(target === "calendar" ? "calendar" : null);
      vi.stubGlobal("Page", (options: Harness) => {
        page = options;
        page.setData = (patch) => Object.assign(page.data, patch);
      });
      const recommendationCount = authRequest.mock.calls.filter(([request]) =>
        request.path.includes("/me/recommendations/"),
      ).length;
      open(Object.fromEntries(returned.searchParams));
      expect(requests[0]?.url).toContain("audience=men");
      await deliver(channelContent("2026-09-24", "men"));
      expect(page.data).toMatchObject({
        audience: "men",
        screenName: target,
        view: { date: "2026-09-24", audience: "men" },
      });
      expect(savedPreference.audience).toBe("women");
      expect(
        authRequest.mock.calls.filter(([request]) => request.path.includes("/me/recommendations/")),
      ).toHaveLength(recommendationCount);
      expect(authRequest.mock.calls.some(([request]) => request.method === "PUT")).toBe(false);
      if (!authenticated) expect(authLogin).not.toHaveBeenCalled();
    },
  );

  it("男装分享进入后，日期加载、预取、缓存回流与刷新保留频道", async () => {
    vi.stubGlobal("FIVE_MINIPROGRAM_DESIGN_PREVIEW", false);
    open({ fortuneDate: "2026-09-24", audience: "men" });
    await deliver(channelContent("2026-09-24", "men"));
    expect(page.data).toMatchObject({ audience: "men" });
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

  it("男装链接回到今天保留频道并拒绝旧日期的晚到响应", async () => {
    open({ fortuneDate: "2026-09-24", audience: "men" });
    const old = requests.shift();
    page.goToday();
    expect(requests[0]?.url).toBe("https://api.five.test/api/v1/today?audience=men");
    await deliver(channelContent("2026-09-25", "men"));
    await deliver(channelContent("2026-09-24", "men"), 200, old);
    expect(page.data).toMatchObject({
      status: "ready",
      selectedDate: "2026-09-25",
      view: { date: "2026-09-25", audience: "men" },
    });
    expect(authLogin).not.toHaveBeenCalled();
  });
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
