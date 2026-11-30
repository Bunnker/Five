import { NativePosterShare } from "../../lib/native-poster-share";
import { apiOrigin } from "../../config";
import {
  ContentSession,
  loadContent,
  normalizeEntry,
  sharePath,
  type Entry,
  type ShareContentKind,
  type ViewState,
} from "../../lib/content";
import { publicTransport } from "../../lib/public-transport";
import { getWechatAuthSession } from "../../lib/wechat-auth-wx";
import { UserPointsApi, type UserPoints } from "../../lib/user-points";
import {
  downloadPosterImage,
  friendShare,
  timelineShare,
  ShareCoverSession,
  isTimelineSinglePage,
  miniPosterUrl,
} from "../../lib/share-cover";

type Data = ViewState & {
  shareKind: ShareContentKind;
  singlePage: boolean;
  poster: string;
  busy: boolean;
  saving: boolean;
  posterMessage: string;
  settings: boolean;
  pointsBalance: string;
  pointsDaily: string;
};
type Methods = {
  nativePoster?: NativePosterShare;
  session?: ContentSession;
  covers?: ShareCoverSession;
  entry?: Entry;
  active: boolean;
  epoch: number;
  previewKey: string;
  posterPending: boolean;
  cancelPosterTransfer?: () => void;
  posterRequest: number;
  visibility: number;
  retry: () => void;
  selectKind: (event: WechatMiniprogram.TouchEvent) => void;
  preparePoster: () => Promise<void>;
  loadPoster: (revalidate: boolean) => Promise<void>;
  stopPosterTransfer: () => void;
  previewPoster: () => void;
  savePoster: () => Promise<void>;
  settings: () => void;
  timeline: () => void;
  showOutfits: () => void;
  viewContent: () => void;
  auth?: ReturnType<typeof getWechatAuthSession>;
  pointsApi?: UserPointsApi;
  loadPoints: () => Promise<void>;
  awardSharePoint: (kind: "share_friend" | "share_timeline") => void;
};
function pointEventKey(kind: string): string {
  const now = new Date(Date.now() + 8 * 60 * 60 * 1_000);
  const date = now.toISOString().slice(0, 10);
  return `share-${kind}-${date}`;
}
Page<Data, Methods>({
  data: {
    status: "loading",
    shareKind: "outfit",
    view: null,
    message: "",
    singlePage: false,
    poster: "",
    busy: false,
    saving: false,
    posterMessage: "",
    settings: false,
    pointsBalance: "—",
    pointsDaily: "登录后分享可累计积分 · 好友/群聊 +1，朋友圈 +1",
  },
  active: false,
  epoch: 0,
  previewKey: "",
  posterPending: false,
  posterRequest: 0,
  visibility: 0,
  onLoad(options) {
    this.nativePoster = new NativePosterShare((busy) => this.setData({ busy }));
    const entry = normalizeEntry(options);
    this.setData({ singlePage: isTimelineSinglePage() });
    if (!entry) {
      this.setData({ status: "error", message: "分享地址不完整，请返回查看当前内容。" });
      return;
    }
    this.entry = entry;
    this.setData({
      shareKind:
        entry.kind ??
        (!entry.posterScene && options.homeSection === "fortune" ? "fortune" : "outfit"),
    });
    this.auth = getWechatAuthSession();
    this.pointsApi = new UserPointsApi(this.auth);
    this.covers = new ShareCoverSession();
    this.session = new ContentSession(
      () => loadContent(entry, publicTransport, apiOrigin),
      (state) => {
        const view = state.status === "ready" ? state.view : null;
        const key = view
          ? JSON.stringify([view.date, view.version, view.audience, this.data.shareKind])
          : "";
        const changed = key !== this.previewKey;
        if (changed) {
          this.previewKey = key;
          this.epoch++;
          this.posterRequest++;
          this.posterPending = false;
          this.stopPosterTransfer();
          this.nativePoster?.cancel();
          this.setData({
            poster: "",
            busy: false,
            posterMessage: "",
            settings: false,
          });
        }
        this.setData(state);
        this.covers?.prepare(view, this.data.shareKind);
        if (!this.data.singlePage) {
          if (view) {
            wx.showShareMenu({ menus: ["shareAppMessage", "shareTimeline"] });
            if (changed || !this.data.poster) void this.loadPoster(false);
          } else wx.hideShareMenu({ menus: ["shareAppMessage", "shareTimeline"] });
        }
      },
      {
        schedule: (callback, delay) => setTimeout(callback, delay),
        cancel: (handle) => clearTimeout(handle),
      },
    );
  },
  onShow() {
    this.active = true;
    void this.auth?.restore().then(() => this.loadPoints());
    void this.session?.show();
  },
  onHide() {
    this.nativePoster?.cancel();
    this.posterRequest++;
    this.posterPending = false;
    this.stopPosterTransfer();
    this.visibility++;
    this.active = false;
    this.epoch++;
    this.setData({ busy: false, saving: false });
    this.session?.suspend();
  },
  onUnload() {
    this.nativePoster?.cancel();
    this.posterRequest++;
    this.posterPending = false;
    this.stopPosterTransfer();
    this.visibility++;
    this.active = false;
    this.epoch++;
    this.session?.hide();
    this.covers?.prepare(null);
  },
  onPullDownRefresh() {
    void (this.session?.refresh() ?? Promise.resolve()).finally(() => wx.stopPullDownRefresh());
  },
  retry() {
    void this.session?.refresh();
  },
  async loadPoints() {
    if (!this.active || this.auth?.state.phase !== "authenticated" || !this.pointsApi) return;
    try {
      const points: UserPoints = await this.pointsApi.get();
      if (this.active)
        this.setData({
          pointsBalance: String(points.balance),
          pointsDaily: `今日已获得分享积分 ${points.dailyEarned}/${points.dailyLimit}`,
        });
    } catch {
      if (this.active)
        this.setData({ pointsBalance: "—", pointsDaily: "积分暂时无法读取，请稍后重试" });
    }
  },
  awardSharePoint(kind) {
    if (this.auth?.state.phase !== "authenticated" || !this.pointsApi) return;
    void this.pointsApi.award(kind, pointEventKey(kind)).then((result) => {
      if (result && this.active)
        this.setData({
          pointsBalance: String(result.balance),
          pointsDaily: `今日已获得分享积分 ${result.dailyEarned}/${result.dailyLimit}`,
        });
    });
  },
  selectKind(event) {
    const kind: unknown = event.currentTarget.dataset.kind;
    if (
      (kind !== "outfit" && kind !== "fortune") ||
      kind === this.data.shareKind ||
      this.data.singlePage ||
      this.data.saving
    )
      return;
    this.nativePoster?.cancel();
    this.epoch++;
    this.posterRequest++;
    this.posterPending = false;
    this.stopPosterTransfer();
    this.setData({
      shareKind: kind,
      poster: "",
      busy: false,
      posterMessage: "",
      settings: false,
    });
    const view = this.session?.view ?? null;
    this.previewKey = view ? JSON.stringify([view.date, view.version, view.audience, kind]) : "";
    this.covers?.prepare(view, kind);
    void this.loadPoster(false);
  },
  preparePoster() {
    return this.loadPoster(true);
  },
  stopPosterTransfer() {
    const cancel = this.cancelPosterTransfer;
    this.cancelPosterTransfer = undefined;
    cancel?.();
  },
  previewPoster() {
    if (!this.active || this.data.singlePage || !this.data.poster || !this.session?.view) return;
    wx.previewImage({ current: this.data.poster, urls: [this.data.poster] });
  },
  async loadPoster(revalidate) {
    if (this.data.singlePage || this.posterPending) return;
    this.posterPending = true;
    const request = ++this.posterRequest;
    const visibility = this.visibility;
    const kind = this.data.shareKind;
    try {
      // Preview follows a fresh content read; saving explicitly rechecks its public availability.
      this.setData({ busy: true, posterMessage: "正在读取海报…", settings: false });
      if (revalidate) await this.session?.refresh(true);
      const view = this.session?.view;
      if (
        !this.active ||
        visibility !== this.visibility ||
        request !== this.posterRequest ||
        kind !== this.data.shareKind
      )
        return;
      if (!view) {
        this.setData({ busy: false, posterMessage: "内容已更新或暂不可用，请重新加载。" });
        return;
      }
      if (kind === "fortune" && !view.publicDaily) {
        this.setData({
          busy: false,
          posterMessage: "所选日期运势尚未准备好，可以先分享每日穿搭。",
        });
        return;
      }
      this.setData({ busy: true });
      const epoch = this.epoch;
      const path = await downloadPosterImage(miniPosterUrl(view, kind), (cancel) => {
        if (!this.active || request !== this.posterRequest || visibility !== this.visibility) {
          cancel();
          return;
        }
        this.cancelPosterTransfer = cancel;
      });
      if (
        !this.active ||
        visibility !== this.visibility ||
        epoch !== this.epoch ||
        request !== this.posterRequest ||
        kind !== this.data.shareKind
      )
        return;
      this.setData({
        busy: false,
        poster: path,
        posterMessage: path
          ? kind === "fortune"
            ? "完整长图已准备好，包含十二生肖全文，保存后可分享到朋友圈或群聊。"
            : "海报已准备好，保存后可在朋友圈选择发布。"
          : "海报暂未准备好，请稍后重试。你仍可直接分享给好友。",
      });
    } finally {
      if (request === this.posterRequest) {
        this.cancelPosterTransfer = undefined;
        this.posterPending = false;
        if (this.active && visibility === this.visibility) this.setData({ busy: false });
      }
    }
  },
  async savePoster() {
    if (this.data.singlePage || this.data.saving || this.data.busy || this.posterPending) return;
    const visibility = this.visibility;
    this.setData({ saving: true });
    try {
      await this.preparePoster();
      if (
        !this.active ||
        visibility !== this.visibility ||
        !this.data.poster ||
        !this.session?.view
      )
        return;
      const epoch = this.epoch;
      await new Promise<void>((resolve) =>
        wx.saveImageToPhotosAlbum({
          filePath: this.data.poster,
          success: () => {
            if (this.active && epoch === this.epoch)
              this.setData({
                posterMessage:
                  this.data.shareKind === "fortune"
                    ? "完整长图已保存到相册，可分享到朋友圈或群聊。"
                    : "已保存到相册。请到微信朋友圈选择这张海报发布。",
                settings: false,
              });
            resolve();
          },
          fail: (error) => {
            if (this.active && epoch === this.epoch) {
              const denied = /auth deny|auth denied|authorize no response|permission/i.test(
                error.errMsg,
              );
              this.setData({
                settings: denied,
                posterMessage: denied
                  ? "保存需要相册权限，可以前往设置后重试。"
                  : "未能保存海报，请重试。",
              });
            }
            resolve();
          },
        }),
      );
    } finally {
      if (this.active) this.setData({ saving: false });
    }
  },
  settings() {
    if (!this.data.singlePage) void wx.openSetting({});
  },
  timeline() {
    if (this.data.singlePage || this.data.busy || this.data.saving) return;
    if (this.data.shareKind === "fortune" && !this.session?.view?.publicDaily) return;
    this.awardSharePoint("share_timeline");
    void this.nativePoster?.open(
      this.session,
      () => this.active,
      this.session?.view?.selectedLook?.lookId,
      this.data.shareKind,
    );
  },
  showOutfits() {
    void wx.pageScrollTo({ selector: "#shared-outfits", duration: 200 });
  },
  viewContent() {
    const view = this.session?.view;
    if (view && !this.data.singlePage)
      void wx.navigateTo({ url: sharePath(view, view.selectedLook?.lookId, this.data.shareKind) });
  },
  onShareAppMessage() {
    this.awardSharePoint("share_friend");
    return friendShare(
      this.session?.view ?? null,
      this.covers,
      this.session?.view?.selectedLook?.lookId,
      this.data.shareKind,
    );
  },
  onShareTimeline() {
    this.awardSharePoint("share_timeline");
    return timelineShare(
      this.session?.view ?? null,
      this.covers,
      this.session?.view?.selectedLook?.lookId,
      this.data.shareKind,
    );
  },
});
