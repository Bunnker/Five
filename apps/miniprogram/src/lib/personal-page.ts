import { personalEntry, personalPageUrl, personalBack } from "./personal-navigation";
import type { Entry } from "./content";
import { apiOrigin, healingTabVisible } from "../config";
import { getWechatAuthSession } from "./wechat-auth-wx";
import type { WechatAuthSession, WechatAuthState } from "./wechat-auth";
import { FavoritesApi, type Favorite } from "./favorites";
import { UserAccountApi } from "./user-account";
import { UserPointsApi } from "./user-points";
import { openOutfitSetupIfNeeded } from "./outfit-preference";
type Card = Favorite & { key: string; imageUrl: string };
type Data = {
  healingTabVisible: boolean;
  phase: WechatAuthState["phase"];
  message: string;
  loading: boolean;
  working: boolean;
  items: Card[];
  total: number;
  nextOffset: number | null;
  nickname: string;
  avatarSrc: string;
  recentItems: Card[];
  profileMessage: string;
  pointsBalance: number;
  pointsDaily: string;
};
type Methods = {
  entry?: Entry;
  navigate: (e: WechatMiniprogram.TouchEvent) => void;
  showAll: () => void;
  back: () => void;
  auth?: WechatAuthSession;
  api?: FavoritesApi;
  profileApi?: UserAccountApi;
  pointsApi?: UserPointsApi;
  identity: () => void;
  editProfile: () => void;
  feedback: () => void;
  unsubscribe?: () => void;
  epoch: number;
  active: boolean;
  load: (more?: boolean) => Promise<void>;
  login: () => Promise<void>;
  logout: () => Promise<void>;
  retry: () => void;
  more: () => void;
  home: () => void;
  calendar: () => void;
  healing: () => void;
  imageError: (e: WechatMiniprogram.CustomEvent) => void;
  open: (e: WechatMiniprogram.TouchEvent) => void;
  remove: (e: WechatMiniprogram.TouchEvent) => Promise<void>;
};
export function registerPersonalPage(fullList = false): void {
  Page<Data, Methods>({
    data: {
      healingTabVisible,
      phase: "anonymous",
      message: "",
      loading: false,
      working: false,
      items: [],
      total: 0,
      nextOffset: null,
      nickname: "",
      avatarSrc: "",
      recentItems: [],
      profileMessage: "",
      pointsBalance: 0,
      pointsDaily: "",
    },
    epoch: 0,
    active: false,
    onLoad(options) {
      this.entry = personalEntry(options);
      this.auth = getWechatAuthSession();
      this.api = new FavoritesApi(this.auth);
      this.profileApi = new UserAccountApi(this.auth);
      this.pointsApi = new UserPointsApi(this.auth);
    },
    onShow() {
      this.active = true;
      this.unsubscribe?.();
      this.setData({ working: false });
      this.unsubscribe = this.auth?.subscribe((s) => {
        if (s.phase !== "authenticated") {
          this.epoch++;
          this.setData({
            phase: s.phase,
            items: [],
            total: 0,
            nextOffset: null,
            nickname: "",
            avatarSrc: "",
            recentItems: [],
            profileMessage: "",
            pointsBalance: 0,
            pointsDaily: "",
            loading: false,
            message: s.message,
          });
        } else this.setData({ phase: s.phase, message: s.message });
      });
      void this.auth?.restore().then(() => this.load());
    },
    onHide() {
      this.active = false;
      this.epoch++;
      this.unsubscribe?.();
      this.setData({
        items: [],
        total: 0,
        nextOffset: null,
        loading: false,
        nickname: "",
        avatarSrc: "",
        recentItems: [],
        profileMessage: "",
      });
    },
    onUnload() {
      this.active = false;
      this.epoch++;
      this.unsubscribe?.();
    },
    async load(more = false) {
      if (!this.active || this.auth?.state.phase !== "authenticated" || !this.api) return;
      const epoch = ++this.epoch;
      const auth = this.auth;
      if (!more && !fullList && auth) {
        void this.profileApi
          ?.profile()
          .then((result) => {
            if (this.active && epoch === this.epoch) {
              this.setData({
                nickname: result.profile.nickname,
                avatarSrc: result.profile.avatarDataUrl ?? "",
                profileMessage: "",
              });
              void openOutfitSetupIfNeeded(
                auth,
                this.entry,
                () => this.active && epoch === this.epoch,
                result.profile,
              );
            }
          })
          .catch(() => {
            if (this.active && epoch === this.epoch)
              this.setData({ profileMessage: "头像昵称暂时未能读取，可重试。" });
          });
      }
      if (!more && !fullList)
        void this.pointsApi
          ?.get()
          .then((points) => {
            if (this.active && epoch === this.epoch)
              this.setData({
                pointsBalance: points.balance,
                pointsDaily: `今日分享积分 ${points.dailyEarned}/${points.dailyLimit}`,
              });
          })
          .catch(() => {});
      const offset = more ? this.data.nextOffset : null;
      if (more && offset === null) return;
      this.setData({
        loading: true,
        message: "",
        ...(more ? {} : { items: [], recentItems: [], total: 0, nextOffset: null }),
      });
      try {
        const result = await this.api.list(offset ?? 0);
        if (epoch !== this.epoch || !this.active) return;
        const items = result.items.map((item) => ({
          ...item,
          key: JSON.stringify([item.fortuneDate, item.lookId]),
          imageUrl: item.preview?.imageUrl.startsWith("/")
            ? apiOrigin + item.preview.imageUrl
            : (item.preview?.imageUrl ?? ""),
        }));
        this.setData({
          items: fullList ? (more ? [...this.data.items, ...items] : items) : [],
          recentItems: fullList ? [] : items.slice(0, 2),
          total: result.total,
          nextOffset: result.nextOffset,
        });
      } catch (error) {
        if (epoch === this.epoch && this.active)
          this.setData({ message: error instanceof Error ? error.message : "暂时无法加载收藏。" });
      } finally {
        if (epoch === this.epoch && this.active) this.setData({ loading: false });
      }
    },
    async login() {
      if (this.data.working) return;
      const auth = this.auth;
      if (!auth) return;
      this.setData({ working: true });
      try {
        await auth.login();
        await openOutfitSetupIfNeeded(auth, this.entry, () => this.active);
        await this.load();
      } finally {
        if (this.active) this.setData({ working: false });
      }
    },
    async logout() {
      if (this.data.working) return;
      this.setData({ working: true });
      try {
        await this.auth?.logout();
      } finally {
        if (this.active) this.setData({ working: false });
      }
    },
    retry() {
      if (this.auth?.state.phase === "authenticated") void this.load();
      else void this.auth?.restore().then(() => this.load());
    },
    more() {
      if (!this.data.loading) void this.load(true);
    },
    home() {
      void wx.reLaunch({ url: personalPageUrl("today", this.entry) });
    },
    calendar() {
      void wx.reLaunch({ url: personalPageUrl("today", this.entry, "calendar") });
    },
    healing() {
      void wx.reLaunch({ url: personalPageUrl("today", this.entry, "healing") });
    },
    identity() {
      if (this.data.phase === "authenticated") this.editProfile();
      else void this.login();
    },
    editProfile() {
      void wx.navigateTo({ url: personalPageUrl("profile", this.entry) });
    },
    feedback() {
      void wx.navigateTo({ url: personalPageUrl("feedback", this.entry) });
    },
    back() {
      personalBack(this.entry);
    },
    showAll() {
      void wx.navigateTo({ url: personalPageUrl("favorites", this.entry) });
    },
    navigate(event) {
      const section: unknown = event.currentTarget.dataset.section;
      if (section === "settings" || section === "feedback")
        void wx.navigateTo({ url: personalPageUrl(section, this.entry) });
      else if (section === "help" || section === "about")
        void wx.navigateTo({ url: personalPageUrl("support", this.entry, section) });
    },
    imageError(event) {
      const key = event.currentTarget.dataset.key;
      this.setData({
        items: this.data.items.map((item) => (item.key === key ? { ...item, imageUrl: "" } : item)),
        recentItems: this.data.recentItems.map((item) =>
          item.key === key ? { ...item, imageUrl: "" } : item,
        ),
      });
    },
    open(event) {
      const item = [...this.data.items, ...this.data.recentItems].find(
        (row) => row.key === event.currentTarget.dataset.key,
      );
      if (!item?.preview) return;
      void wx.navigateTo({
        url: `/pages/look/index?fortuneDate=${encodeURIComponent(item.fortuneDate)}&lookId=${encodeURIComponent(item.lookId)}&expectedContentVersion=${encodeURIComponent(item.contentVersion)}${item.audience === undefined ? "" : `&audience=${encodeURIComponent(item.audience)}`}`,
      });
    },
    async remove(event) {
      const item = [...this.data.items, ...this.data.recentItems].find(
        (row) => row.key === event.currentTarget.dataset.key,
      );
      if (!item || this.data.working || !this.api) return;
      this.setData({ working: true });
      try {
        await this.api.remove(item.fortuneDate, item.lookId);
        if (this.active) await this.load();
      } catch (error) {
        if (this.active)
          this.setData({ message: error instanceof Error ? error.message : "移除失败，请重试。" });
      } finally {
        if (this.active) this.setData({ working: false });
      }
    },
    onPullDownRefresh() {
      void this.load().finally(() => wx.stopPullDownRefresh());
    },
  });
}
