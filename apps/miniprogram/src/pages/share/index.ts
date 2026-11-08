import { NativePosterShare } from "../../lib/native-poster-share";
import { apiOrigin } from "../../config";
import {
  ContentSession,
  loadContent,
  normalizeEntry,
  sharePath,
  type Entry,
  type ViewState,
} from "../../lib/content";
import { publicTransport } from "../../lib/public-transport";
import { getWechatAuthSession } from "../../lib/wechat-auth-wx";
import { UserPointsApi, type UserPoints } from "../../lib/user-points";
import {
  downloadShareImage,
  friendShare,
  timelineShare,
  ShareCoverSession,
  isTimelineSinglePage,
  SHARE_FALLBACK,
} from "../../lib/share-cover";

type Data = ViewState & {
  singlePage: boolean;
  cover: string;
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
  visibility: number;
  retry: () => void;
  prepareCover: () => void;
  preparePoster: () => Promise<void>;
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
    view: null,
    message: "",
    singlePage: false,
    cover: SHARE_FALLBACK.friend,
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
    this.auth = getWechatAuthSession();
    this.pointsApi = new UserPointsApi(this.auth);
    this.covers = new ShareCoverSession();
    this.session = new ContentSession(
      () => loadContent(entry, publicTransport, apiOrigin),
      (state) => {
        const view = state.status === "ready" ? state.view : null;
        const key = view ? JSON.stringify([view.date, view.version]) : "";
        if (key !== this.previewKey) {
          this.previewKey = key;
          this.epoch++;
          this.setData({
            cover: SHARE_FALLBACK.friend,
            poster: "",
            busy: false,
            posterMessage: "",
            settings: false,
          });
        }
        this.setData(state);
        this.covers?.prepare(view);
        if (!this.data.singlePage) {
          if (view) {
            wx.showShareMenu({ menus: ["shareAppMessage", "shareTimeline"] });
            this.prepareCover();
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
    this.visibility++;
    this.active = false;
    this.epoch++;
    this.setData({ busy: false, saving: false });
    this.session?.suspend();
  },
  onUnload() {
    this.nativePoster?.cancel();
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
  prepareCover() {
    const view = this.session?.view;
    if (!view) return;
    const epoch = this.epoch;
    void downloadShareImage(
      `${apiOrigin}/api/v1/share-covers/${encodeURIComponent(view.date)}/${encodeURIComponent(view.version)}/friend`,
    ).then((path) => {
      if (path && this.active && epoch === this.epoch) this.setData({ cover: path });
    });
  },
  async preparePoster() {
    if (this.data.singlePage || this.posterPending) return;
    this.posterPending = true;
    const visibility = this.visibility;
    try {
      // Refresh before downloading a derivative; neither an old screen nor a local image authorizes reuse.
      this.setData({ busy: true, posterMessage: "正在读取海报…", settings: false });
      await this.session?.refresh();
      const view = this.session?.view;
      if (!this.active || visibility !== this.visibility) return;
      if (!view) {
        this.setData({ busy: false, posterMessage: "内容已更新或暂不可用，请重新加载。" });
        return;
      }
      this.setData({ busy: true });
      const epoch = this.epoch;
      const path = await downloadShareImage(
        `${apiOrigin}/api/v1/mini-program-posters/${encodeURIComponent(view.date)}/${encodeURIComponent(view.version)}`,
      );
      if (!this.active || visibility !== this.visibility || epoch !== this.epoch) return;
      this.setData({
        busy: false,
        poster: path,
        posterMessage: path
          ? "海报已准备好，保存后可在朋友圈选择发布。"
          : "海报暂未准备好，请稍后重试。你仍可直接分享给好友。",
      });
    } finally {
      this.posterPending = false;
      if (this.active && visibility === this.visibility) this.setData({ busy: false });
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
                posterMessage: "已保存到相册。请到微信朋友圈选择这张海报发布。",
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
    this.awardSharePoint("share_timeline");
    void this.nativePoster?.open(
      this.session,
      () => this.active,
      this.session?.view?.selectedLook?.lookId,
    );
  },
  showOutfits() {
    void wx.pageScrollTo({ selector: "#shared-outfits", duration: 200 });
  },
  viewContent() {
    const view = this.session?.view;
    if (view && !this.data.singlePage)
      void wx.navigateTo({ url: sharePath(view, view.selectedLook?.lookId) });
  },
  onShareAppMessage() {
    this.awardSharePoint("share_friend");
    return friendShare(
      this.session?.view ?? null,
      this.covers,
      this.session?.view?.selectedLook?.lookId,
    );
  },
  onShareTimeline() {
    this.awardSharePoint("share_timeline");
    return timelineShare(
      this.session?.view ?? null,
      this.covers,
      this.session?.view?.selectedLook?.lookId,
    );
  },
});
