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
import { apiOrigin, development, healingTabVisible } from "../config";
import { DesignPreview } from "../development/design-preview";
import {
  ContentSession,
  normalizeEntry,
  sharePath,
  type Entry,
  type ContentView,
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
import type { WechatAuthSession } from "./wechat-auth";
import { getWechatAuthSession } from "./wechat-auth-wx";
import {
  DEFAULT_OUTFIT_AUDIENCE,
  isOutfitAudience,
  openOutfitSetupIfNeeded,
  OUTFIT_AUDIENCE_LABELS,
  type OutfitAudience,
} from "./outfit-preference";
import { UserPointsApi } from "./user-points";
import {
  adjacentDate,
  calendarForwardWeek,
  calendarMonth,
  calendarWeek,
  isCalendarDate,
  PUBLIC_FUTURE_OUTFIT_DAYS,
} from "../../../web/src/lib/public-calendar";

function initialData() {
  return {
    status: "loading" as ViewState["status"],
    view: null as ViewState["view"],
    message: "",
    development,
    healingTabVisible,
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
    homeSection: "elements" as "elements" | "fortune",
    activeZodiacAnchor: "",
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
    datePolicy: "",
    accessLabel: "",
    lockTitle: "",
    lockDescription: "",
    lockFoot: "",
    portraitFailed: false,
    dateScrollInto: "",
    audience: DEFAULT_OUTFIT_AUDIENCE,
    outfitAudienceLabel: "",
    showTodayOutfits: false,
    authMessage: "",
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
function dateCacheKey(date: string, audience: OutfitAudience): string {
  return `${date}::${audience}`;
}
type Methods = {
  introEligible?: boolean;
  introInProgress?: boolean;
  outfitSetupEligible?: boolean;
  offerOutfitSetup: () => void;
  forcedIntroStep?: number;
  guideRevision?: number;
  openShare: () => void;
  shareView: () => ContentView | null;
  updateShare: () => void;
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
    audience?: OutfitAudience,
  ) => Extract<LoadResult, { ok: true }> | undefined;
  prefetchAdjacent: (selected: string, civilDate: string) => void;
  reloadCalendar: (force?: boolean) => void;
  prepareSession: (entry: Entry) => void;
  loadAccountOutfitsFromFortune: (view: ContentView | null | undefined) => void;
  loadDate: (date: string, fromSwipe?: boolean) => void;
  stepDate: (delta: number) => void;
  showFutureLimitToast: () => void;
  entry?: Entry;
  linkedAudience?: OutfitAudience;
  preview?: DesignPreview;
  preferredLookId?: string;
  touchStart?: { x: number; y: number };
  renderHome: (state?: ViewState) => void;
  renderDateSelection: () => void;
  retry: () => void;
  goToday: () => void;
  selectDate: (event: Touch) => void;
  switchScreen: (event: Touch) => void;
  switchHomeSection: (event: Touch) => void;
  jumpToZodiac: (event: Touch) => void;
  backToZodiacIndex: () => void;
  openHealing: (event: Touch) => void;
  shiftMonth: (event: Touch) => void;
  swipeStart: (event: Touch) => void;
  swipeEnd: (event: Touch) => void;
  swipeCancel: () => void;
  resetPreview: () => void;
  toggleTier: (event: WechatMiniprogram.CustomEvent<{ tierCode: string }>) => void;
  showOutfits: (event?: WechatMiniprogram.CustomEvent<{ tierCode?: string }>) => void;
  selectLook: (event: Touch) => void;
  openLook: (event: WechatMiniprogram.CustomEvent<{ lookId: string }>) => void;
  previewShare: () => void;
  portraitError: () => void;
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
      if (options.homeSection === "fortune") this.setData({ homeSection: "fortune" });
      if (options.section === "calendar" || options.section === "healing")
        this.setData({ screenName: options.section });
      this.auth = this.data.singlePage ? undefined : getWechatAuthSession();
      if (this.auth) this.pointsApi = new UserPointsApi(this.auth);
      if (FIVE_MINIPROGRAM_DESIGN_PREVIEW && options.designPreview === "1") {
        this.preview = new DesignPreview();
        if (options.fortuneDate) this.preview.select(options.fortuneDate);
        this.setData({ designPreview: true });
        return;
      }
      const entry = normalizeEntry(options);
      this.outfitSetupEligible = Boolean(
        entry &&
        !options.guide &&
        !options.section &&
        !entry.audience &&
        !entry.kind &&
        shouldIntroduce(entry, this.data.singlePage, false),
      );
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
      if (entry.kind !== undefined || entry.posterScene)
        this.setData({ homeSection: entry.kind === "fortune" ? "fortune" : "elements" });
      if (entry.audience !== undefined && entry.kind !== "fortune") {
        this.linkedAudience = isOutfitAudience(entry.audience)
          ? entry.audience
          : DEFAULT_OUTFIT_AUDIENCE;
        this.setData({ audience: this.linkedAudience });
      }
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
      if (!result.ok || result.ttlMs <= 0 || !isOutfitAudience(result.view.audience)) return;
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
          audience: this.linkedAudience,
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
          const revision = this.dateCacheRevision;
          const result = await loadPersonalizedContent(
            entry,
            publicTransport,
            apiOrigin,
            previewNetworkDiagnostics(),
          );
          if (
            result.ok &&
            this.pageVisible &&
            this.session === session &&
            revision === this.dateCacheRevision
          ) {
            // A public fortune share never consulted the account's outfit preference.
            if (entry.kind === "fortune") this.loadAccountOutfitsFromFortune(result.view);
            else this.cacheDate(result);
          }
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
    loadAccountOutfitsFromFortune(view) {
      if (
        !view ||
        this.entry?.kind !== "fortune" ||
        this.data.homeSection !== "elements" ||
        this.data.singlePage
      )
        return;
      this.prepareSession({ fortuneDate: view.date, expectedContentVersion: view.version });
      void this.session?.show();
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
        month: date.slice(0, 7),
      });
      this.prepareSession({
        fortuneDate: date,
        channelId: "organic",
        audience: this.linkedAudience,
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
        this.setData({ authMessage: state.message });
        if (state.phase === "authenticated" && introductionPointsPending()) {
          void this.pointsApi
            ?.award("add_to_mini_program", "onboarding-add-to-mini-program-v3")
            .then((result) => {
              if (result) clearIntroductionPointsPending();
            });
        }
      });
      void this.auth?.restore().then(() => this.offerOutfitSetup());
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
    offerOutfitSetup() {
      if (!this.auth || !this.outfitSetupEligible) return;
      const revision = this.dateCacheRevision;
      void openOutfitSetupIfNeeded(this.auth, this.entry, () =>
        Boolean(
          this.pageVisible &&
          revision === this.dateCacheRevision &&
          this.data.screenName === "home" &&
          this.data.status !== "loading" &&
          !this.data.introOpen &&
          !(this.introInProgress && this.data.readable),
        ),
      );
    },
    openMine() {
      const view = this.session?.view ?? this.data.view;
      const entry: Entry = this.preview
        ? {}
        : {
            ...(view
              ? { fortuneDate: view.date, expectedContentVersion: view.version }
              : { fortuneDate: this.data.selectedDate }),
            audience: this.linkedAudience,
          };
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
      const readable = access === "free" && Boolean(view);
      const visibleAudience = isOutfitAudience(view?.audience) ? view.audience : this.data.audience;
      const currentOutfitDate = this.calendarSummary?.publicContentContext.servedFortuneDate;
      if (
        this.entry?.posterScene &&
        this.entry.kind !== "fortune" &&
        isOutfitAudience(view?.audience)
      )
        this.linkedAudience = view.audience;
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
      const accessLabel = readable ? "可查看" : "";
      this.setData({
        status: preview ? "ready" : (response?.status ?? this.data.status),
        view: readable ? view : null,
        message: response?.message ?? this.data.message,
        selectedDate: selected,
        activeZodiacAnchor:
          readable && selected === this.data.selectedDate ? this.data.activeZodiacAnchor : "",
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
          ? "静态样例 · 可直接查看已准备内容"
          : this.entry?.fortuneDate
            ? "所选日期 · 已公开内容"
            : "未来30日内 · 以已发布内容为准",
        paletteTitle: preview?.paletteTitle() ?? "当日宜穿",
        accessLabel,
        lockTitle: access === "preparing" ? "这一天，正在准备" : "所选日期尚未提供",
        lockDescription:
          access === "preparing"
            ? "内容还未准备好，就绪后再来看。"
            : preview
              ? "该日期没有设计预览样例，可返回已有样例查看。"
              : "所选日期内容暂不可用，请稍后刷新或选择其他日期。",
        lockFoot: preview ? "仅展示已有设计样例" : "未来30日内，以已发布内容为准",
        dateScrollInto: dates.length ? `day-${dates[0].date}` : "",
        audience: visibleAudience,
        outfitAudienceLabel: isOutfitAudience(view?.audience)
          ? OUTFIT_AUDIENCE_LABELS[view.audience]
          : "",
        showTodayOutfits: Boolean(
          readable &&
          view?.looks.length === 0 &&
          !preview &&
          !this.data.singlePage &&
          this.entry?.fortuneDate &&
          currentOutfitDate &&
          view.date !== currentOutfitDate,
        ),
        ...selection,
        ...homeContent(readable ? view : null, this.data.expandedTier, isToday),
      });
      if (
        readable &&
        !preview &&
        !this.data.singlePage &&
        this.data.screenName !== "healing" &&
        this.data.homeSection === "elements" &&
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
      if (response?.status === "ready" || response?.status === "error") this.offerOutfitSetup();
      this.updateShare();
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
      this.setData({ expandedTier: "" });
      // 切日重新投影可用内容，准备中或缺失样例不能保留上一日正文。
      this.renderHome();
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
        });
        this.renderHome();
        void wx.pageScrollTo({ scrollTop: 0, duration: 0 });
      } else {
        this.prepareSession({ audience: this.linkedAudience });
        this.preferredLookId = undefined;
        this.setData({
          selectedDate: "",
          swipeDirection: "",
          month: "",
          screenName: "home",
          expandedTier: "",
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
        swipeDirection: "",
        introOpen: false,
      });
      this.renderHome();
      if (next === "home") this.offerOutfitSetup();
      void wx.pageScrollTo({ scrollTop: 0, duration: 0 });
    },
    switchHomeSection(event) {
      const section: unknown = event.currentTarget.dataset.section;
      if (section !== "elements" && section !== "fortune") return;
      if (section === this.data.homeSection && this.data.screenName === "home") return;
      this.touchStart = undefined;
      this.setData({
        homeSection: section,
        screenName: "home",
        introOpen: false,
        swipeDirection: "",
      });
      this.loadAccountOutfitsFromFortune(this.session?.view);
      this.offerOutfitSetup();
      this.updateShare();
      void wx.pageScrollTo({ scrollTop: 0, duration: 0 });
    },
    jumpToZodiac(event) {
      if (
        this.data.screenName !== "home" ||
        this.data.homeSection !== "fortune" ||
        !this.data.readable
      )
        return;
      const anchor: unknown = event.currentTarget.dataset.anchor;
      const readings = this.data.view?.publicDaily?.zodiacReadings?.items;
      if (typeof anchor !== "string" || !readings?.some((item) => item.anchorId === anchor)) return;
      this.setData({ activeZodiacAnchor: anchor });
      void wx.pageScrollTo({ selector: `#${anchor}`, offsetTop: -72, duration: 300 });
    },
    backToZodiacIndex() {
      if (
        this.data.screenName !== "home" ||
        this.data.homeSection !== "fortune" ||
        !this.data.readable ||
        !this.data.view?.publicDaily?.zodiacReadings
      )
        return;
      void wx.pageScrollTo({ selector: "#fortune-zodiac-index", offsetTop: -72, duration: 300 });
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
    resetPreview() {
      if (FIVE_MINIPROGRAM_DESIGN_PREVIEW && this.preview) {
        this.preview = new DesignPreview();
        this.setData({ month: "", expandedTier: "" });
        this.renderHome();
      }
    },
    toggleTier(event) {
      const code = event.detail.tierCode;
      if (!this.data.view?.tiers.some((tier) => tier.tierCode === code)) return;
      this.setData({ expandedTier: this.data.expandedTier === code ? "" : code });
      this.renderHome();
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
          : sharePath(view, id) + (this.linkedAudience ? "" : "&followAccountAudience=1");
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
      this.offerOutfitSetup();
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
    shareView() {
      const view = this.data.readable && !this.preview ? (this.session?.view ?? null) : null;
      return this.data.homeSection === "fortune" || isOutfitAudience(view?.audience) ? view : null;
    },
    updateShare() {
      const view = this.shareView();
      const kind = this.data.homeSection === "fortune" ? "fortune" : "outfit";
      this.shareCovers?.prepare(view, kind);
      if (!this.data.singlePage) {
        if (view && this.data.screenName !== "healing")
          wx.showShareMenu({ menus: ["shareAppMessage", "shareTimeline"] });
        else wx.hideShareMenu({ menus: ["shareAppMessage", "shareTimeline"] });
      }
    },
    openShare() {
      const view = this.shareView();
      if (view && !this.data.singlePage && this.data.screenName !== "healing") {
        const kind = this.data.homeSection === "fortune" ? "fortune" : "outfit";
        // Keep the local outfit choice when the user switches poster tabs.
        // Outgoing fortune links and poster requests remain public and omit it.
        const localAudience =
          kind === "fortune" && view.audience ? `&audience=${view.audience}` : "";
        void wx.navigateTo({
          url:
            sharePath(view, undefined, kind).replace("/pages/today/", "/pages/share/") +
            localAudience,
        });
      }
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
        content: `${view.dateLabel} · ${this.data.heroWeekday}\n农历${view.calendar.lunarDateText} · ${view.calendar.dayElementLabel}日\n${this.data.homeSection === "fortune" ? "查看当日运势与十二生肖解读" : "查看当日穿搭"}\n仅设计预览，不发送给好友。`,
        showCancel: false,
        confirmText: "知道了",
      });
    },
    portraitError() {
      this.setData({ portraitFailed: true });
    },
    onShareAppMessage() {
      return friendShare(
        this.shareView(),
        this.shareCovers,
        undefined,
        this.data.homeSection === "fortune" ? "fortune" : "outfit",
      );
    },
    onShareTimeline() {
      return timelineShare(
        this.shareView(),
        this.shareCovers,
        undefined,
        this.data.homeSection === "fortune" ? "fortune" : "outfit",
      );
    },
  });
}
