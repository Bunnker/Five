import { ShareCoverSession, friendShare, timelineShare, isTimelineSinglePage } from "./share-cover";
import { personalPageUrl } from "./personal-navigation";
import { getWechatAuthSession } from "./wechat-auth-wx";
import { FavoritesApi } from "./favorites";
import { openOutfitSetupIfNeeded } from "./outfit-preference";
import { apiOrigin, development } from "../config";
import { getDesignPreviewView } from "../development/design-preview";
import {
  ContentSession,
  loadContent,
  normalizeEntry,
  sharePath,
  type Entry,
  type ViewState,
} from "./content";
import { gallerySelection, lookIdForTier, type GallerySelection } from "./gallery";
import { previewNetworkDiagnostics } from "./preview-network-diagnostics";
import { publicTransport } from "./public-transport";

type Data = ViewState &
  GallerySelection & {
    singlePage: boolean;
    development: boolean;
    detail: boolean;
    basisOpen: boolean;
    formulasOpen: boolean;
    designPreview: boolean;
    favoriteSaved: boolean;
    favoriteBusy: boolean;
    favoriteMessage: string;
  };
type Methods = {
  shareCovers?: ShareCoverSession;
  favoriteEpoch: number;
  favoriteActive: boolean;
  favoriteUnsubscribe?: () => void;
  refreshFavorite: () => Promise<void>;
  toggleFavorite: () => Promise<void>;
  openMine: () => void;
  openFeedback: () => void;
  session?: ContentSession;
  entry?: Entry;
  preferredLookId?: string;
  retry: () => void;
  openLook: (event: WechatMiniprogram.CustomEvent<{ lookId: string }>) => void;
  selectLook: (event: WechatMiniprogram.TouchEvent) => void;
  showOutfits: (event?: WechatMiniprogram.CustomEvent<{ tierCode?: string }>) => void;
  goToday: () => void;
  toggleBasis: () => void;
  toggleFormulas: () => void;
  openShare: () => void;
  previewShare: () => void;
};

export function registerContentPage(detail: boolean): void {
  Page<Data, Methods>({
    data: {
      status: "loading",
      view: null,
      message: "",
      development,
      singlePage: false,
      detail,
      basisOpen: false,
      formulasOpen: false,
      designPreview: false,
      favoriteSaved: false,
      favoriteBusy: false,
      favoriteMessage: "",
      ...gallerySelection(null),
    },
    favoriteEpoch: 0,
    favoriteActive: false,
    onLoad(options) {
      this.shareCovers = new ShareCoverSession();
      this.setData({ singlePage: isTimelineSinglePage() });
      const entry = normalizeEntry(options);
      if (!entry || (detail && !entry.lookId)) {
        this.setData({ status: "error", message: "分享地址不完整，请返回查看当前内容。" });
        return;
      }
      this.entry = entry;
      if (FIVE_MINIPROGRAM_DESIGN_PREVIEW && options.designPreview === "1") {
        const view = getDesignPreviewView(entry.fortuneDate ?? "", entry.lookId);
        this.setData({
          designPreview: true,
          status: view ? "ready" : "error",
          view,
          message: view ? "" : "该日穿搭尚未准备好，请返回查看其他日期。",
          ...gallerySelection(view),
        });
        // 演示视图不创建网络会话，也不能以模拟日期和版本向好友发送内容。
        wx.hideShareMenu({ menus: ["shareAppMessage", "shareTimeline"] });
        return;
      }
      this.session = new ContentSession(
        () => loadContent(entry, publicTransport, apiOrigin, previewNetworkDiagnostics()),
        (state) => {
          const selection = gallerySelection(
            state.status === "ready" ? state.view : null,
            this.preferredLookId,
          );
          // 只跨刷新记住身份；图片与配方必须来自同一次最新响应。
          if (state.status === "ready") this.preferredLookId = selection.activeLookId;
          this.setData({ ...state, ...selection, favoriteSaved: false });
          this.shareCovers?.prepare(state.status === "ready" ? state.view : null);
          if (!this.data.singlePage) {
            if (state.status === "ready") {
              wx.showShareMenu({ menus: ["shareAppMessage", "shareTimeline"] });
              void this.refreshFavorite();
            } else wx.hideShareMenu({ menus: ["shareAppMessage", "shareTimeline"] });
          }
        },
        {
          schedule: (callback, delay) => setTimeout(callback, delay),
          cancel: (id) => clearTimeout(id),
        },
      );
    },
    onShow() {
      if (this.data.singlePage) {
        void this.session?.show();
        return;
      }
      this.favoriteActive = true;
      const auth = getWechatAuthSession();
      this.favoriteUnsubscribe = auth.subscribe((state) => {
        if (state.phase !== "authenticated") {
          this.favoriteEpoch++;
          this.setData({ favoriteSaved: false });
        }
      });
      void this.session?.show();
      void auth.restore().then(() => this.refreshFavorite());
    },
    onHide() {
      this.favoriteActive = false;
      this.favoriteEpoch++;
      this.favoriteUnsubscribe?.();
      this.session?.suspend();
    },
    onUnload() {
      this.shareCovers?.prepare(null);
      this.favoriteActive = false;
      this.favoriteEpoch++;
      this.favoriteUnsubscribe?.();
      this.session?.hide();
    },
    onPullDownRefresh() {
      void (this.session?.refresh() ?? Promise.resolve()).finally(() => wx.stopPullDownRefresh());
    },
    openMine() {
      const view = this.data.view;
      void wx.navigateTo({
        url: personalPageUrl(
          "mine",
          !this.data.designPreview && view
            ? {
                fortuneDate: view.date,
                expectedContentVersion: view.version,
                lookId: view.selectedLook?.lookId,
                followAccountAudience: this.entry?.followAccountAudience,
                ...(view.audience === undefined ? {} : { audience: view.audience }),
              }
            : {},
        ),
      });
    },
    openFeedback() {
      const view = this.session?.view;
      if (!view || this.data.designPreview) return;
      void wx.navigateTo({
        url: `/pages/feedback/index?fortuneDate=${encodeURIComponent(view.date)}&expectedContentVersion=${encodeURIComponent(view.version)}${view.selectedLook ? `&lookId=${encodeURIComponent(view.selectedLook.lookId)}` : ""}`,
      });
    },
    async refreshFavorite() {
      const view = this.data.view,
        auth = getWechatAuthSession();
      if (
        !this.favoriteActive ||
        this.data.designPreview ||
        this.data.favoriteBusy ||
        !view?.selectedLook ||
        auth.state.phase !== "authenticated"
      )
        return;
      const epoch = ++this.favoriteEpoch;
      try {
        const saved = await new FavoritesApi(auth).state(
          view.date,
          view.selectedLook.lookId,
          view.version,
        );
        if (epoch === this.favoriteEpoch && this.favoriteActive)
          this.setData({ favoriteSaved: saved, favoriteMessage: "" });
      } catch (error) {
        if (epoch === this.favoriteEpoch && this.favoriteActive)
          this.setData({
            favoriteMessage: error instanceof Error ? error.message : "收藏状态读取失败。",
          });
      }
    },
    async toggleFavorite() {
      if (this.data.favoriteBusy) return;
      if (this.data.designPreview) {
        this.setData({ favoriteMessage: "当前是设计演示，请在已发布的真实穿搭中收藏。" });
        return;
      }
      const view = this.data.view;
      if (!view?.selectedLook) return;
      this.setData({ favoriteBusy: true, favoriteMessage: "" });
      const auth = getWechatAuthSession();
      const needsLogin = auth.state.phase !== "authenticated";
      try {
        if (needsLogin) await auth.login();
        if (!this.favoriteActive) return;
        if (auth.state.phase !== "authenticated") {
          this.setData({ favoriteMessage: auth.state.message || "请先完成微信登录。" });
          return;
        }
        const epoch = ++this.favoriteEpoch,
          api = new FavoritesApi(auth),
          saved = this.data.favoriteSaved;
        if (saved) await api.remove(view.date, view.selectedLook.lookId);
        else await api.save(view.date, view.selectedLook.lookId, view.version);
        if (
          epoch === this.favoriteEpoch &&
          this.favoriteActive &&
          this.data.view?.version === view.version
        )
          this.setData({
            favoriteSaved: !saved,
            favoriteMessage: saved ? "已取消收藏。" : "已收藏，可以在“我的”中查看。",
          });
      } catch (error) {
        if (this.favoriteActive)
          this.setData({
            favoriteMessage: error instanceof Error ? error.message : "收藏暂时不可用，请重试。",
          });
      } finally {
        this.setData({ favoriteBusy: false });
        if (needsLogin) await openOutfitSetupIfNeeded(auth, this.entry, () => this.favoriteActive);
      }
    },
    retry() {
      void this.session?.refresh();
    },
    goToday() {
      const view = this.session?.view ?? this.data.view;
      const date = view?.date ?? this.entry?.fortuneDate;
      const fallbackUrl = this.data.designPreview
        ? `/pages/today/index?designPreview=1${date ? `&fortuneDate=${encodeURIComponent(date)}` : ""}`
        : view
          ? sharePath(view)
          : personalPageUrl("today", {
              ...(date ? { fortuneDate: date } : {}),
              ...(this.entry?.audience === undefined ? {} : { audience: this.entry.audience }),
            });
      // 原生页面栈保留首页日期与滚动位置；从分享直达时回到同一日期。
      if (getCurrentPages().length > 1) {
        void wx.navigateBack({ delta: 1, fail: () => void wx.reLaunch({ url: fallbackUrl }) });
      } else {
        void wx.reLaunch({ url: fallbackUrl });
      }
    },
    selectLook(event) {
      const view = this.session?.view;
      const lookId: unknown = event.currentTarget.dataset.lookid;
      if (!view || typeof lookId !== "string" || !view.looks.some((look) => look.lookId === lookId))
        return;
      this.preferredLookId = lookId;
      this.setData(gallerySelection(view, lookId));
    },
    showOutfits(event) {
      const view = this.session?.view;
      const tierCode: unknown = event?.detail?.tierCode;
      if (view && tierCode !== undefined) {
        const lookId = lookIdForTier(view, tierCode);
        if (lookId) {
          this.preferredLookId = lookId;
          this.setData(gallerySelection(view, lookId));
        }
      }
      void wx.pageScrollTo({ selector: "#outfits", duration: 250 });
    },
    toggleBasis() {
      this.setData({ basisOpen: !this.data.basisOpen });
    },
    toggleFormulas() {
      this.setData({ formulasOpen: !this.data.formulasOpen });
    },
    openLook(event) {
      const view = this.session?.view;
      const lookId = event.detail.lookId;
      if (view && view.looks.some((look) => look.lookId === lookId)) {
        void wx.navigateTo({ url: sharePath(view, lookId) });
      }
    },
    openShare() {
      const view = this.session?.view;
      if (view && !this.data.designPreview && !this.data.singlePage)
        void wx.navigateTo({
          url: sharePath(view, view.selectedLook?.lookId)
            .replace("/pages/look/", "/pages/share/")
            .replace("/pages/today/", "/pages/share/"),
        });
    },
    previewShare() {
      wx.showToast({ title: "演示内容暂不发送分享", icon: "none" });
    },
    onShareAppMessage() {
      const view = !this.data.designPreview ? (this.session?.view ?? null) : null;
      return friendShare(view, this.shareCovers, detail ? view?.selectedLook?.lookId : undefined);
    },
    onShareTimeline() {
      const view = !this.data.designPreview ? (this.session?.view ?? null) : null;
      return timelineShare(view, this.shareCovers, detail ? view?.selectedLook?.lookId : undefined);
    },
  });
}
