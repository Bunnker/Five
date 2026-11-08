import {
  shouldIntroduce,
  introductionCompleted,
  completeIntroduction,
  markIntroductionPointsPending,
  introductionPointsPending,
  clearIntroductionPointsPending,
  addBannerDismissedToday,
  markAddBannerDismissedToday,
} from "./onboarding";
import { ShareCoverSession, friendShare, timelineShare, isTimelineSinglePage } from "./share-cover";
import { personalPageUrl } from "./personal-navigation";
import {
  loadCalendarSummary,
  calendarDateLabel,
  calendarElement,
  type PublicCalendarSummary,
} from "../../../web/src/lib/public-calendar-summary";
import { loadPersonalizedContent } from "./personalized-content";
import { previewNetworkDiagnostics } from "./preview-network-diagnostics";
import { apiOrigin, development } from "../config";
import { DesignPreview } from "../development/design-preview";
import {
  ContentSession,
  normalizeEntry,
  sharePath,
  type Entry,
  type LoadResult,
  type ViewState,
} from "./content";
import { gallerySelection, lookIdForTier } from "./gallery";
import { publicTransport } from "./public-transport";
import {
  homeCalendar,
  homeContent,
  homeDateCell,
  shiftedMonth,
  type HomeAccess,
  type HomeDate,
  type HomeDateCell,
} from "./home-model";
import type { WechatAuthSession, WechatAuthState } from "./wechat-auth";
import type { components } from "@five/api-contract";
import { getWechatAuthSession } from "./wechat-auth-wx";
import { UserAccountApi, userOperationKey } from "./user-account";
import { UserPointsApi } from "./user-points";
import {
  adjacentDate,
  calendarForwardWeek,
  calendarMonth,
  calendarWeek,
  isCalendarDate,
  PUBLIC_FUTURE_OUTFIT_DAYS,
} from "../../../web/src/lib/public-calendar";

type UserAudience = components["schemas"]["UserAudience"];
const audienceOptions: Array<{ code: UserAudience; label: string }> = [
  { code: "all", label: "都看" },
  { code: "women", label: "女装" },
  { code: "men", label: "男装" },
];

function authPageData(state: WechatAuthState) {
  const labels: Record<WechatAuthState["phase"], string> = {
    anonymous: "微信登录",
    restoring: "验证中",
    authenticating: "登录中",
    authenticated: "已登录",
    "signing-out": "退出中",
    unverified: "验证登录",
    "logout-failed": "重试退出",
    unavailable: "登录不可用",
  };
  return {
    authPhase: state.phase,
    authLabel: labels[state.phase],
    authBusy: ["restoring", "authenticating", "signing-out"].includes(state.phase),
    authMessage: state.message,
  };
}

function initialData() {
  return {
    status: "loading" as ViewState["status"],
    view: null as ViewState["view"],
    message: "",
    development,
    designPreview: false,
    singlePage: false,
    introOpen: false,
    introStep: 0,
    introCapsuleStep: false,
    introTarget: { left: 16, top: 24, width: 320, height: 80 },
    introViewportHeight: 600,
    introViewportWidth: 375,
    introAndroid: false,
    addBannerVisible: true,
    screenName: "home",
    selectedDate: "",
    swipeDirection: "" as "" | "next" | "previous",
    civilDate: "",
    month: "",
    monthLabel: "",
    dateChips: [] as HomeDateCell[],
    calendarCells: [] as HomeDateCell[],
    weekdays: ["一", "二", "三", "四", "五", "六", "日"],
    access: "unavailable" as HomeAccess,
    readable: false,
    expandedTier: "",
    paletteTitle: "当日宜穿",
    afternoon: false,
    previewMember: false,
    sheetOpen: false,
    fortuneSheetOpen: false,
    datePolicy: "",
    accessLabel: "",
    lockTitle: "",
    lockDescription: "",
    lockFoot: "",
    portraitFailed: false,
    silkFailed: false,
    dateScrollInto: "",
    audience: "all" as UserAudience,
    audienceOptions,
    audienceExplicit: false,
    audienceSaving: false,
    audienceMessage: "",
    ...authPageData({ phase: "anonymous", message: "" }),
    ...gallerySelection(null),
    ...homeContent(null),
  };
}
type Data = ReturnType<typeof initialData>;
type Touch = WechatMiniprogram.TouchEvent;
type CachedDate = {
  civilDate: string;
  expiresAt: number;
  result: Extract<LoadResult, { ok: true }>;
};
function dateCacheKey(date: string, audience: UserAudience | undefined): string {
  return `${date}::${audience ?? "all"}`;
}
type Methods = {
  introEligible?: boolean;
  introInProgress?: boolean;
  forcedIntroStep?: number;
  guideRevision?: number;
  openShare: () => void;
  openAddGuide: () => void;
  dismissAddBanner: () => void;
  nextIntro: () => void;
  previousIntro: () => void;
  measureIntro: () => void;
  finishIntro: (event?: WechatMiniprogram.CustomEvent<{ skipped?: boolean }>) => void;
  shareCovers?: ShareCoverSession;
  auth?: WechatAuthSession;
  pointsApi?: UserPointsApi;
  unsubscribeAuth?: () => void;
  openMine: () => void;
  session?: ContentSession;
  calendarSummary?: PublicCalendarSummary;
  calendarSequence?: number;
  calendarRange?: string;
  calendarTimer?: ReturnType<typeof setTimeout>;
  pageVisible?: boolean;
  dateCache?: Map<string, CachedDate>;
  prefetchingDates?: Map<string, Promise<void>>;
  dateCacheRevision?: number;
  clearDateCache: () => void;
  cacheDate: (result: LoadResult) => void;
  cachedDate: (
    date: string,
    audience?: UserAudience,
  ) => Extract<LoadResult, { ok: true }> | undefined;
  prefetchAdjacent: (selected: string, civilDate: string) => void;
  reloadCalendar: (force?: boolean) => void;
  prepareSession: (entry: Entry) => void;
  loadDate: (date: string, fromSwipe?: boolean) => void;
  stepDate: (delta: number) => void;
  showFutureLimitToast: () => void;
  entry?: Entry;
  preview?: DesignPreview;
  preferredLookId?: string;
  touchStart?: { x: number; y: number };
  renderHome: (state?: ViewState) => void;
  renderDateSelection: () => void;
  retry: () => void;
  goToday: () => void;
  selectDate: (event: Touch) => void;
  switchScreen: (event: Touch) => void;
  openHealing: (event: Touch) => void;
  shiftMonth: (event: Touch) => void;
  swipeStart: (event: Touch) => void;
  swipeEnd: (event: Touch) => void;
  swipeCancel: () => void;
  toggleTime: () => void;
  toggleMember: () => void;
  resetPreview: () => void;
  openSheet: () => void;
  closeSheet: () => void;
  openFortuneSheet: () => void;
  closeFortuneSheet: () => void;
  swallowFortuneSheet: () => void;
  fortuneSheetTouchStart: (event: Touch) => void;
  fortuneSheetTouchEnd: (event: Touch) => void;
  fortuneSheetTouchStartY?: number;
  unlockDay: () => void;
  previewMembership: () => void;
  swallow: () => void;
  toggleTier: (event: WechatMiniprogram.CustomEvent<{ tierCode: string }>) => void;
  switchAudience: (event: Touch) => void;
  saveAudience: () => void;
  showOutfits: (event?: WechatMiniprogram.CustomEvent<{ tierCode?: string }>) => void;
  selectLook: (event: Touch) => void;
  openLook: (event: WechatMiniprogram.CustomEvent<{ lookId: string }>) => void;
  previewShare: () => void;
  portraitError: () => void;
  silkError: () => void;
};

export function registerHomePage(): void {
  Page<Data, Methods>({
    data: initialData(),
    onLoad(options) {
      this.shareCovers = new ShareCoverSession();
      if (addBannerDismissedToday()) this.setData({ addBannerVisible: false });
      if (options.guide === "intro" || options.guide === "add") {
        this.forcedIntroStep = options.guide === "add" ? 3 : 0;
      }
      this.setData({ singlePage: isTimelineSinglePage() });
      if (options.section === "calendar" || options.section === "healing")
        this.setData({ screenName: options.section });
      this.auth = this.data.singlePage ? undefined : getWechatAuthSession();
      if (this.auth) this.pointsApi = new UserPointsApi(this.auth);
      if (FIVE_MINIPROGRAM_DESIGN_PREVIEW && options.designPreview === "1") {
        this.preview = new DesignPreview();
        if (options.fortuneDate) this.preview.select(options.fortuneDate);
        this.preview.afternoon = options.time === "pm";
        this.preview.member = options.member === "1";
        this.setData({ designPreview: true });
        return;
      }
      const entry = normalizeEntry(options);
      this.introEligible = Boolean(
        entry &&
        options.section !== "calendar" &&
        options.section !== "healing" &&
        shouldIntroduce(entry, this.data.singlePage, introductionCompleted()),
      );
      if (!entry) {
        this.setData({ status: "error", message: "分享地址不完整，请返回查看当前内容。" });
        return;
      }
      if (entry.audience !== undefined)
        this.setData({ audience: entry.audience, audienceExplicit: true });
      if (options.section === "calendar" && entry.fortuneDate)
        this.setData({ month: entry.fortuneDate.slice(0, 7) });
      this.prepareSession(entry);
    },
    clearDateCache() {
      this.dateCacheRevision = (this.dateCacheRevision ?? 0) + 1;
      this.dateCache?.clear();
      this.prefetchingDates?.clear();
    },
    cacheDate(result) {
      if (!result.ok || result.ttlMs <= 0) return;
      const civilDate = result.view.civilDate ?? this.data.civilDate;
      if (!civilDate) return;
      this.dateCache ??= new Map();
      this.dateCache.set(dateCacheKey(result.view.date, result.view.audience), {
        civilDate,
        expiresAt: Date.now() + result.ttlMs,
        result,
      });
    },
    cachedDate(date, audience) {
      const selectedAudience = audience ?? this.data.audience;
      const cached = this.dateCache?.get(dateCacheKey(date, selectedAudience));
      if (!cached || cached.civilDate !== this.data.civilDate) return undefined;
      const ttlMs = cached.expiresAt - Date.now();
      if (ttlMs <= 0) {
        this.dateCache?.delete(dateCacheKey(date, selectedAudience));
        return undefined;
      }
      return { ...cached.result, ttlMs };
    },
    prefetchAdjacent(selected, civilDate) {
      if (!this.pageVisible || !civilDate) return;
      const tomorrow = adjacentDate(civilDate, 1);
      const target = selected === civilDate ? tomorrow : selected === tomorrow ? civilDate : "";
      if (!target || this.cachedDate(target) || this.prefetchingDates?.has(target)) return;
      const day = this.calendarSummary?.days.find((item) => item.fortuneDate === target);
      if (day?.contentAvailable === false) return;
      const revision = this.dateCacheRevision ?? 0;
      const pending = loadPersonalizedContent(
        {
          fortuneDate: target,
          channelId: "organic",
          ...(this.data.audienceExplicit ? { audience: this.data.audience } : {}),
        },
        publicTransport,
        apiOrigin,
        previewNetworkDiagnostics(),
      )
        .then((result) => {
          if (this.pageVisible && revision === (this.dateCacheRevision ?? 0))
            this.cacheDate(result);
        })
        .catch(() => {});
      this.prefetchingDates ??= new Map();
      this.prefetchingDates.set(target, pending);
      void pending.finally(() => {
        if (this.prefetchingDates?.get(target) === pending) this.prefetchingDates.delete(target);
      });
    },
    prepareSession(entry) {
      this.shareCovers?.prepare(null);
      this.session?.hide(false);
      this.entry = entry;
      this.setData({ selectedDate: entry.fortuneDate ?? this.data.selectedDate });
      const session = new ContentSession(
        async () => {
          const result = await loadPersonalizedContent(
            entry,
            publicTransport,
            apiOrigin,
            previewNetworkDiagnostics(),
          );
          if (this.pageVisible && this.session === session) this.cacheDate(result);
          return result;
        },
        (state) => this.renderHome(state),
        {
          schedule: (callback, delay) => setTimeout(callback, delay),
          cancel: (id) => clearTimeout(id),
        },
      );
      this.session = session;
    },
    loadDate(date, fromSwipe = false) {
      if (!isCalendarDate(date)) return;
      const cached = this.cachedDate(date, this.data.audience);
      const swipeDirection = fromSwipe ? (date > this.data.selectedDate ? "next" : "previous") : "";
      this.preferredLookId = undefined;
      this.setData({
        screenName: "home",
        swipeDirection,
        expandedTier: "",
        sheetOpen: false,
        month: date.slice(0, 7),
      });
      this.prepareSession({
        fortuneDate: date,
        channelId: "organic",
        ...(this.data.audienceExplicit ? { audience: this.data.audience } : {}),
      });
      void this.session?.show(cached);
      if (!fromSwipe) void wx.pageScrollTo({ scrollTop: 0, duration: 0 });
    },
    stepDate(delta) {
      if (delta !== -1 && delta !== 1) return;
      if (this.preview) {
        this.preview.step(delta);
        this.renderDateSelection();
      } else if (this.data.selectedDate && this.data.civilDate) {
        const selected = this.data.selectedDate;
        if (selected < this.data.civilDate || (delta < 0 && selected <= this.data.civilDate))
          return;
        const next = adjacentDate(selected, delta);
        // The calendar summary is a navigation hint and may be briefly stale
        // while a newly published date is propagating. Let the date endpoint
        // make the final availability decision so a swipe cannot reject a
        // valid date based on an older summary response. The seven-day strip
        // is the horizontal navigation boundary; the last chip gives the user
        // a direct limit prompt instead of silently trying an eighth date.
        const lastChip = this.data.dateChips[this.data.dateChips.length - 1]?.date;
        if (
          (lastChip !== undefined && next > lastChip) ||
          next > adjacentDate(this.data.civilDate, PUBLIC_FUTURE_OUTFIT_DAYS)
        ) {
          this.showFutureLimitToast();
          return;
        }
        this.loadDate(next, true);
      }
    },
    onResize() {
      if (this.data.introOpen) this.measureIntro();
    },
    onShow() {
      this.pageVisible = true;
      // 主页没有未保存表单；清理其他页面留下的离开确认，避免系统右滑返回再次弹阻止提示。
      wx.disableAlertBeforeUnload?.();
      this.unsubscribeAuth?.();
      this.unsubscribeAuth = this.auth?.subscribe((state) => {
        this.setData(authPageData(state));
        if (state.phase === "authenticated" && introductionPointsPending()) {
          void this.pointsApi
            ?.award("add_to_mini_program", "onboarding-add-to-mini-program-v3")
            .then((result) => {
              if (result) clearIntroductionPointsPending();
            });
        }
      });
      void this.auth?.restore();
      if (FIVE_MINIPROGRAM_DESIGN_PREVIEW && this.preview) this.renderHome();
      else void this.session?.show();
    },
    onHide() {
      this.guideRevision = (this.guideRevision ?? 0) + 1;
      this.pageVisible = false;
      this.clearDateCache();
      this.calendarSequence = (this.calendarSequence ?? 0) + 1;
      if (this.calendarTimer !== undefined) clearTimeout(this.calendarTimer);
      this.calendarSummary = undefined;
      this.calendarRange = undefined;
      this.unsubscribeAuth?.();
      this.unsubscribeAuth = undefined;
      this.session?.hide();
      if (this.preview)
        this.setData({
          view: null,
          readable: false,
          sheetOpen: false,
          dateChips: [],
          calendarCells: [],
          ...homeContent(null),
          ...gallerySelection(null),
        });
    },
    onUnload() {
      this.guideRevision = (this.guideRevision ?? 0) + 1;
      this.shareCovers?.prepare(null);
      this.pageVisible = false;
      this.clearDateCache();
      this.calendarSequence = (this.calendarSequence ?? 0) + 1;
      if (this.calendarTimer !== undefined) clearTimeout(this.calendarTimer);
      this.unsubscribeAuth?.();
      this.unsubscribeAuth = undefined;
      this.session?.hide();
    },
    openMine() {
      const view = this.session?.view ?? this.data.view;
      const entry = this.preview
        ? {}
        : view
          ? { fortuneDate: view.date, expectedContentVersion: view.version }
          : { fortuneDate: this.data.selectedDate };
      void wx.navigateTo({ url: personalPageUrl("mine", entry) });
    },
    openAddGuide() {
      if (this.data.singlePage || this.data.designPreview) return;
      void wx.navigateTo({ url: "/pages/today/index?guide=add" });
    },
    dismissAddBanner() {
      markAddBannerDismissedToday();
      this.setData({ addBannerVisible: false });
    },
    onPullDownRefresh() {
      if (FIVE_MINIPROGRAM_DESIGN_PREVIEW && this.preview) {
        this.renderHome();
        wx.stopPullDownRefresh();
      } else {
        this.clearDateCache();
        void (this.session?.refresh() ?? Promise.resolve()).finally(() => wx.stopPullDownRefresh());
      }
    },
    reloadCalendar(force = false) {
      if (this.preview || !this.pageVisible) return;
      const range =
        this.data.screenName === "calendar"
          ? calendarMonth(this.data.month).map((cell) => cell.date)
          : this.data.civilDate
            ? calendarForwardWeek(this.data.civilDate)
            : calendarWeek(this.data.selectedDate);
      const start = range[0],
        end = range[range.length - 1];
      if (!start || !end) return;
      const key = `${start}:${end}`;
      if (!force && key === this.calendarRange) return;
      this.calendarRange = key;
      const sequence = (this.calendarSequence = (this.calendarSequence ?? 0) + 1);
      if (this.calendarTimer !== undefined) clearTimeout(this.calendarTimer);
      void loadCalendarSummary(start, end, publicTransport).then((result) => {
        if (!this.pageVisible || sequence !== this.calendarSequence) return;
        this.calendarSummary = result?.summary;
        this.renderHome();
        this.calendarTimer = setTimeout(() => {
          this.calendarSummary = undefined;
          this.reloadCalendar(true);
          this.renderHome();
        }, result?.ttlMs ?? 15000);
      });
    },
    renderHome(response) {
      const preview = FIVE_MINIPROGRAM_DESIGN_PREVIEW ? this.preview : undefined;
      const view = preview
        ? preview.view()
        : response
          ? response.view
          : (this.session?.view ?? null);
      const ready = preview ? true : response ? response.status === "ready" : Boolean(view);
      const selected =
        preview?.selected ?? view?.date ?? this.entry?.fortuneDate ?? this.data.selectedDate;
      const civilDate = preview
        ? ""
        : (view?.civilDate ??
          this.calendarSummary?.requestContext.civilDate ??
          this.data.civilDate);
      const access: HomeAccess = preview?.access() ?? (view && ready ? "free" : "unavailable");
      const readable = (access === "free" || access === "unlocked") && Boolean(view);
      const visibleAudience = view?.audience ?? this.data.audience;
      const dates: HomeDate[] =
        preview?.dates() ??
        calendarForwardWeek(civilDate).map((date): HomeDate => ({
          date,
          day: Number(date.slice(8)),
          label:
            this.calendarSummary?.days.find((item) => item.fortuneDate === date)?.dateLabel ??
            calendarDateLabel(date, civilDate),
          access: view && ready && date === view.date ? "free" : "queryable",
          element:
            view && ready && date === view.date
              ? (view.colorBasis?.elementLabel ?? view.calendar.dayElementLabel)
              : calendarElement(
                  this.calendarSummary?.days.find((item) => item.fortuneDate === date),
                ).replace("—", ""),
        }));
      const selectedIndex = dates.findIndex((day) => day.date === selected);
      const month =
        this.data.screenName === "home"
          ? selected.slice(0, 7) || this.data.month
          : this.data.month || selected.slice(0, 7);
      const selection = gallerySelection(readable ? view : null, this.preferredLookId);
      if (readable) this.preferredLookId = selection.activeLookId;
      const isToday = preview
        ? selectedIndex === 0
        : Boolean(view && !this.entry?.fortuneDate && !view.notice);
      const accessLabel =
        access === "free"
          ? "免费查看"
          : access === "unlocked"
            ? preview?.member
              ? "会员提前看"
              : "这一天已解锁"
            : "";
      this.setData({
        status: preview ? "ready" : (response?.status ?? this.data.status),
        view: readable ? view : null,
        message: response?.message ?? this.data.message,
        selectedDate: selected,
        civilDate,
        access,
        readable,
        dateChips: dates.map((day) => homeDateCell(day, selected)),
        calendarCells: homeCalendar(
          preview
            ? dates
            : [
                ...dates.filter((day) => day.element),
                ...(this.calendarSummary?.days ?? []).map((day) => ({
                  date: day.fortuneDate,
                  day: Number(day.fortuneDate.slice(8)),
                  label: day.dateLabel,
                  access: "queryable" as const,
                  element: calendarElement(day),
                })),
              ],
          selected,
          month,
          !preview,
        ),
        month,
        monthLabel: month ? `${Number(month.slice(0, 4))}年${Number(month.slice(5))}月` : "",
        datePolicy: preview
          ? preview.afternoon
            ? "未来30日已免费开放"
            : "未来30日内可查看已发布穿搭"
          : this.entry?.fortuneDate
            ? "所选日期 · 已公开内容"
            : "未来30日内 · 以已发布内容为准",
        paletteTitle: preview?.paletteTitle() ?? "当日宜穿",
        afternoon: preview?.afternoon ?? false,
        previewMember: preview?.member ?? false,
        fortuneSheetOpen: false,
        accessLabel,
        lockTitle:
          access === "soon"
            ? "未来30日内可查看"
            : access === "preparing"
              ? "这一天，正在准备"
              : "提前安排这一天",
        lockDescription:
          access === "soon"
            ? "未来30日内的已发布日期，可直接查看穿衣参考。"
            : access === "preparing"
              ? "穿搭内容还未准备好，就绪后再来看。"
              : "提前看配色与穿搭，为接下来的安排留一点从容。",
        lockFoot:
          access === "soon"
            ? "以服务端已发布内容为准"
            : access === "preparing"
              ? "无需解锁准备中的内容"
              : "可查看未来30日内已发布的穿搭",
        dateScrollInto: dates.length ? `day-${dates[0].date}` : "",
        audience: visibleAudience,
        ...selection,
        ...homeContent(readable ? view : null, this.data.expandedTier, isToday),
      });
      if (
        readable &&
        !preview &&
        !this.data.singlePage &&
        this.data.screenName !== "healing" &&
        (this.introEligible ||
          this.forcedIntroStep !== undefined ||
          (this.introInProgress && !this.data.introOpen)) &&
        this.pageVisible
      ) {
        this.introEligible = false;
        this.setData({
          introOpen: true,
          introStep: this.forcedIntroStep ?? (this.introInProgress ? this.data.introStep : 0),
          introCapsuleStep:
            this.forcedIntroStep === 3 ||
            (this.forcedIntroStep === undefined &&
              (this.introInProgress ? this.data.introStep : 0) === 3),
        });
        this.introInProgress = true;
        this.forcedIntroStep = undefined;
        wx.nextTick?.(() => this.measureIntro());
      }
      if (!readable) this.setData({ introOpen: false });
      this.shareCovers?.prepare(readable && !preview ? view : null);
      if (!this.data.singlePage) {
        if (readable && !preview && this.data.screenName !== "healing")
          wx.showShareMenu({ menus: ["shareAppMessage", "shareTimeline"] });
        else wx.hideShareMenu({ menus: ["shareAppMessage", "shareTimeline"] });
      }
      if (!preview && response?.status !== "loading")
        this.reloadCalendar(response?.status === "ready");
      if (!preview && response?.status === "ready") this.prefetchAdjacent(selected, civilDate);
    },
    retry() {
      if (this.preview) this.renderHome();
      else {
        this.clearDateCache();
        void this.session?.refresh();
      }
    },
    renderDateSelection() {
      this.setData({ expandedTier: "", sheetOpen: false });
      // 日五行是公开日期提示；先清空不可读正文，再承接完整穿搭的解锁说明。
      this.renderHome();
      if (this.preview && this.data.access === "locked") this.openSheet();
    },
    goToday() {
      if (FIVE_MINIPROGRAM_DESIGN_PREVIEW && this.preview) {
        const today = this.preview.dates()[0]?.date;
        if (today) this.preview.select(today);
        this.setData({
          screenName: "home",
          swipeDirection: "",
          expandedTier: "",
          month: today?.slice(0, 7) ?? "",
          sheetOpen: false,
        });
        this.renderHome();
        void wx.pageScrollTo({ scrollTop: 0, duration: 0 });
      } else {
        this.prepareSession(this.data.audienceExplicit ? { audience: this.data.audience } : {});
        this.preferredLookId = undefined;
        this.setData({
          selectedDate: "",
          swipeDirection: "",
          month: "",
          screenName: "home",
          expandedTier: "",
          sheetOpen: false,
        });
        void this.session?.show();
        void wx.pageScrollTo({ scrollTop: 0, duration: 0 });
      }
    },
    showFutureLimitToast() {
      wx.showToast({ title: "该日期暂未开放穿搭，请选择未来30日内的日期", icon: "none" });
    },
    selectDate(event) {
      const date: unknown = event.currentTarget.dataset.date;
      if (typeof date !== "string") return;
      if (!this.preview) {
        const day = this.calendarSummary?.days.find((item) => item.fortuneDate === date);
        if (
          (this.data.civilDate &&
            date > adjacentDate(this.data.civilDate, PUBLIC_FUTURE_OUTFIT_DAYS)) ||
          day?.contentAvailable === false
        ) {
          this.showFutureLimitToast();
          return;
        }
        this.loadDate(date);
        return;
      }
      if (!this.preview.select(date)) return;
      this.setData({ screenName: "home" });
      this.renderDateSelection();
      void wx.pageScrollTo({ scrollTop: 0, duration: 0 });
    },
    switchScreen(event) {
      const next: unknown = event.currentTarget.dataset.screen;
      if (next !== "home" && next !== "calendar" && next !== "healing") return;
      this.touchStart = undefined;
      this.setData({
        screenName: next,
        sheetOpen: false,
        fortuneSheetOpen: false,
        swipeDirection: "",
        introOpen: false,
      });
      this.renderHome();
      void wx.pageScrollTo({ scrollTop: 0, duration: 0 });
    },
    openHealing(event) {
      const practice: unknown = event.currentTarget.dataset.practice;
      if (practice !== "say" && practice !== "practice") return;
      void wx.navigateTo({
        url: `/jido/pages/${practice}/index`,
        fail: () => void wx.showToast({ title: "暂时没能打开，请再试一次", icon: "none" }),
      });
    },
    shiftMonth(event) {
      const delta = Number(event.currentTarget.dataset.delta);
      if (delta !== -1 && delta !== 1) return;
      this.setData({ month: shiftedMonth(this.data.month, delta) });
      this.renderHome();
    },
    swipeStart(event) {
      if (this.data.screenName === "healing") return;
      if (this.data.status !== "ready") return;
      const touch = event.touches[0];
      this.touchStart =
        event.touches.length === 1 && touch ? { x: touch.clientX, y: touch.clientY } : undefined;
    },
    swipeEnd(event) {
      const touch = event.changedTouches[0];
      const start = this.touchStart;
      this.touchStart = undefined;
      if (!touch || !start || this.data.status !== "ready") return;
      const dx = touch.clientX - start.x,
        dy = touch.clientY - start.y;
      if (Math.abs(dx) > 45 && Math.abs(dx) > Math.abs(dy) * 1.5) {
        if (this.data.screenName === "home") this.stepDate(dx < 0 ? 1 : -1);
        else if (
          dx > 0 &&
          this.data.selectedDate === this.data.dateChips[this.data.dateChips.length - 1]?.date
        )
          this.showFutureLimitToast();
      }
    },
    swipeCancel() {
      this.touchStart = undefined;
    },
    toggleTime() {
      if (this.preview) {
        this.preview.afternoon = !this.preview.afternoon;
        this.setData({ sheetOpen: false });
        this.renderHome();
      }
    },
    toggleMember() {
      if (this.preview) {
        this.preview.member = !this.preview.member;
        this.setData({ expandedTier: "", sheetOpen: false });
        this.renderHome();
      }
    },
    resetPreview() {
      if (FIVE_MINIPROGRAM_DESIGN_PREVIEW && this.preview) {
        this.preview = new DesignPreview();
        this.setData({ month: "", expandedTier: "", sheetOpen: false });
        this.renderHome();
      }
    },
    openSheet() {
      if (this.preview && this.data.access !== "preparing") this.setData({ sheetOpen: true });
    },
    closeSheet() {
      this.setData({ sheetOpen: false });
    },
    openFortuneSheet() {
      if (this.data.readable && this.data.view?.publicDaily !== undefined)
        this.setData({ fortuneSheetOpen: true });
    },
    closeFortuneSheet() {
      this.setData({ fortuneSheetOpen: false });
    },
    swallowFortuneSheet() {
      /* Keep taps inside the fortune sheet from closing the scrim. */
    },
    fortuneSheetTouchStart(event) {
      const touch = event.touches[0];
      if (touch) this.fortuneSheetTouchStartY = touch.clientY;
    },
    fortuneSheetTouchEnd(event) {
      const touch = event.changedTouches[0];
      const startY = this.fortuneSheetTouchStartY;
      this.fortuneSheetTouchStartY = undefined;
      if (touch && startY !== undefined && touch.clientY - startY > 56) this.closeFortuneSheet();
    },
    unlockDay() {
      if (this.preview) {
        this.preview.unlock();
        this.setData({ sheetOpen: false });
        this.renderHome();
      }
    },
    previewMembership() {
      if (this.preview) {
        this.preview.member = true;
        this.setData({ sheetOpen: false });
        this.renderHome();
      }
    },
    swallow() {
      /* 阻止权益抽屉内部点击触发遮罩关闭。 */
    },
    toggleTier(event) {
      const code = event.detail.tierCode;
      if (!this.data.view?.tiers.some((tier) => tier.tierCode === code)) return;
      this.setData({ expandedTier: this.data.expandedTier === code ? "" : code });
      this.renderHome();
    },
    switchAudience(event) {
      if (this.data.singlePage || this.data.designPreview) return;
      const code = event.currentTarget.dataset.audience as UserAudience;
      if (!audienceOptions.some((item) => item.code === code) || code === this.data.audience)
        return;
      this.preferredLookId = undefined;
      this.setData({
        audience: code,
        audienceExplicit: true,
        audienceMessage: "",
        expandedTier: "",
        sheetOpen: false,
        status: "loading",
      });
      const entry: Entry = {
        ...(this.entry ?? { fortuneDate: this.data.selectedDate, channelId: "organic" }),
        audience: code,
      };
      this.prepareSession(entry);
      void this.session?.show();
    },
    saveAudience() {
      if (this.data.audienceSaving) return;
      const audience = this.data.audience;
      if (audience !== "all" && (this.data.view?.looks.length ?? 0) < 3) {
        this.setData({ audienceMessage: "该频道凑齐三套真实穿搭后才能保存为偏好。" });
        return;
      }
      if (this.auth?.state.phase !== "authenticated") {
        this.openMine();
        return;
      }
      const auth = this.auth;
      const label = audienceOptions.find((item) => item.code === audience)?.label ?? "当前";
      this.setData({ audienceSaving: true, audienceMessage: "正在保存频道偏好…" });
      void new UserAccountApi(auth)
        .profile()
        .then((result) =>
          new UserAccountApi(auth).save(
            {
              revision: result.profile.revision,
              nickname: result.profile.nickname,
              preferences: {
                audience,
                scenes: result.profile.preferences.scenes,
              },
            },
            userOperationKey(),
          ),
        )
        .then(() => {
          this.setData({ audienceMessage: `已保存“${label}”偏好，之后会优先按这个频道排列。` });
        })
        .catch((error: unknown) => {
          this.setData({
            audienceMessage: error instanceof Error ? error.message : "保存失败，请稍后重试。",
          });
        })
        .finally(() => this.setData({ audienceSaving: false }));
    },
    selectLook(event) {
      const view = this.data.view;
      const id: unknown = event.currentTarget.dataset.lookid;
      if (!view || typeof id !== "string" || !view.looks.some((look) => look.lookId === id)) return;
      this.preferredLookId = id;
      this.setData(gallerySelection(view, id));
    },
    showOutfits(event) {
      const view = this.data.view;
      if (!view) return;
      if (event?.detail?.tierCode) {
        const id = lookIdForTier(view, event.detail.tierCode);
        if (id) {
          this.preferredLookId = id;
          this.setData(gallerySelection(view, id));
        }
      }
      void wx.pageScrollTo({ selector: "#outfits", duration: 250 });
    },
    openLook(event) {
      const view = this.data.view;
      const id = event.detail.lookId;
      if (!view?.looks.some((look) => look.lookId === id)) return;
      const url =
        FIVE_MINIPROGRAM_DESIGN_PREVIEW && this.preview
          ? `/pages/look/index?designPreview=1&fortuneDate=${encodeURIComponent(view.date)}&lookId=${encodeURIComponent(id)}`
          : sharePath(view, id);
      void wx.navigateTo({ url });
    },
    finishIntro(event) {
      this.introInProgress = false;
      completeIntroduction();
      if (!event?.detail?.skipped) {
        markIntroductionPointsPending();
        if (this.auth?.state.phase === "authenticated")
          void this.pointsApi
            ?.award("add_to_mini_program", "onboarding-add-to-mini-program-v3")
            .then((result) => {
              if (result) clearIntroductionPointsPending();
            });
      }
      this.guideRevision = (this.guideRevision ?? 0) + 1;
      this.setData({ introOpen: false, introCapsuleStep: false });
      void wx.pageScrollTo({ scrollTop: 0, duration: 0 });
    },
    nextIntro() {
      if (this.data.introStep >= 4) {
        this.finishIntro();
        return;
      }
      const nextStep = this.data.introStep + 1;
      this.setData({ introStep: nextStep, introCapsuleStep: nextStep === 3 });
      this.measureIntro();
    },
    previousIntro() {
      const previousStep = Math.max(0, this.data.introStep - 1);
      this.setData({ introStep: previousStep, introCapsuleStep: previousStep === 3 });
      this.measureIntro();
    },
    measureIntro() {
      if (!this.data.introOpen || !this.pageVisible) return;
      const revision = (this.guideRevision = (this.guideRevision ?? 0) + 1);
      const window = wx.getWindowInfo();
      let android = false;
      try {
        android = wx.getDeviceInfo().platform === "android";
      } catch {
        /* Generic instructions stay available. */
      }
      this.setData({
        introViewportWidth: window.windowWidth,
        introViewportHeight: window.windowHeight,
        introAndroid: android,
      });
      if (this.data.introStep === 3 && this.data.introCapsuleStep) {
        void wx.pageScrollTo({ scrollTop: 0, duration: 0 });
        const capsule = wx.getMenuButtonBoundingClientRect();
        this.setData({
          introTarget: {
            left: capsule.left,
            top: -capsule.height,
            width: capsule.width,
            height: capsule.height,
          },
        });
        return;
      }
      const selector = [".fh-hero-scene", ".fh-date-scroll", ".fh-look-tabs", "", ".fh-share"][
        this.data.introStep
      ];
      if (!selector) return;
      const measure = (scroll: boolean) => {
        const query = wx.createSelectorQuery();
        query.select(selector).boundingClientRect();
        query.selectViewport().scrollOffset();
        query.exec((results) => {
          if (revision !== this.guideRevision || !this.data.introOpen || !this.pageVisible) return;
          const target = results[0] as WechatMiniprogram.BoundingClientRectCallbackResult | null;
          const position = results[1] as { scrollTop?: number } | null;
          if (!target || !target.width || !target.height) {
            this.setData({
              introTarget: { left: 16, top: 24, width: window.windowWidth - 32, height: 64 },
            });
            return;
          }
          if (scroll && this.data.introStep === 0) {
            void wx.pageScrollTo({
              selector: ".fh-hero-scene",
              offsetTop: 0,
              duration: 0,
              complete: () => wx.nextTick(() => measure(false)),
            });
            return;
          }
          if (scroll && (target.top < 20 || target.bottom > window.windowHeight * 0.48)) {
            void wx.pageScrollTo({
              scrollTop: Math.max(0, (position?.scrollTop ?? 0) + target.top - 64),
              duration: 0,
              complete: () => wx.nextTick(() => measure(false)),
            });
            return;
          }
          this.setData({
            introTarget: {
              left: target.left,
              top: target.top,
              width: target.width,
              height: Math.min(target.height, window.windowHeight * 0.42),
            },
          });
        });
      };
      measure(true);
    },
    openShare() {
      const view = this.data.readable && !this.preview ? this.session?.view : null;
      if (view && !this.data.singlePage)
        void wx.navigateTo({ url: sharePath(view).replace("/pages/today/", "/pages/share/") });
    },
    previewShare() {
      if (
        !FIVE_MINIPROGRAM_DESIGN_PREVIEW ||
        !this.preview ||
        !this.data.readable ||
        !this.data.view
      )
        return;
      const view = this.data.view;
      void wx.showModal({
        title: "分享卡片预览",
        content: `${view.dateLabel} · ${this.data.heroWeekday}\n农历${view.calendar.lunarDateText} · ${view.calendar.dayElementLabel}日\n查看当日穿搭\n仅设计预览，不发送给好友。`,
        showCancel: false,
        confirmText: "知道了",
      });
    },
    portraitError() {
      this.setData({ portraitFailed: true });
    },
    silkError() {
      this.setData({ silkFailed: true });
    },
    onShareAppMessage() {
      const view = this.data.readable && !this.preview ? (this.session?.view ?? null) : null;
      return friendShare(view, this.shareCovers);
    },
    onShareTimeline() {
      const view = this.data.readable && !this.preview ? (this.session?.view ?? null) : null;
      return timelineShare(view, this.shareCovers);
    },
  });
}
