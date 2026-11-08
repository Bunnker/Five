import { personalEntry, personalBack } from "../../lib/personal-navigation";
import type { Entry } from "../../lib/content";
import type { components } from "@five/api-contract";
import { getWechatAuthSession } from "../../lib/wechat-auth-wx";
import type { WechatAuthSession } from "../../lib/wechat-auth";
import { UserAccountApi, userOperationKey } from "../../lib/user-account";
type S = components["schemas"];
type Data = {
  profile: S["UserProfile"] | null;
  options: Array<S["UserPreferenceAvailability"] & { label: string }>;
  nickname: string;
  audience: S["UserAudience"];
  commute: boolean;
  casual: boolean;
  avatarSrc: string;
  message: string;
  loading: boolean;
  saving: boolean;
  dirty: boolean;
  loggedIn: boolean;
};
type Methods = {
  entry?: Entry;
  api?: UserAccountApi;
  auth?: WechatAuthSession;
  unsubscribe?: () => void;
  epoch: number;
  active: boolean;
  avatarBase64?: string | null;
  pendingKey?: string;
  pendingBody?: string;
  load: () => Promise<void>;
  retry: () => void;
  save: (e?: WechatMiniprogram.CustomEvent<{ value: { nickname?: string } }>) => Promise<void>;
  login: () => Promise<void>;
  changeNickname: (e: WechatMiniprogram.CustomEvent<{ value: string }>) => void;
  changeAudience: (e: WechatMiniprogram.TouchEvent) => void;
  changeScene: (e: WechatMiniprogram.TouchEvent) => void;
  chooseAvatar: (e: WechatMiniprogram.CustomEvent<{ avatarUrl: string }>) => void;
  removeAvatar: () => void;
  back: () => void;
};
Page<Data, Methods>({
  data: {
    profile: null,
    options: [],
    nickname: "",
    audience: "all",
    commute: false,
    casual: false,
    avatarSrc: "",
    message: "",
    loading: false,
    saving: false,
    dirty: false,
    loggedIn: false,
  },
  epoch: 0,
  active: false,
  onLoad(options) {
    this.entry = personalEntry(options);
    this.auth = getWechatAuthSession();
    this.api = new UserAccountApi(this.auth);
  },
  onShow() {
    this.active = true;
    this.unsubscribe?.();
    this.unsubscribe = this.auth?.subscribe((s) => {
      if (s.phase !== "authenticated") {
        this.epoch++;
        this.avatarBase64 = undefined;
        this.setData({
          loggedIn: false,
          profile: null,
          avatarSrc: "",
          nickname: "",
          options: [],
          dirty: false,
          saving: false,
        });
      } else this.setData({ loggedIn: true });
    });
    void this.auth?.restore().then(() => this.load());
  },
  onHide() {
    this.active = false;
    this.epoch++;
    this.unsubscribe?.();
    this.setData({ profile: null, avatarSrc: "", nickname: "", options: [] });
  },
  onUnload() {
    this.active = false;
    this.epoch++;
    this.unsubscribe?.();
  },
  async load() {
    if (!this.api || this.auth?.state.phase !== "authenticated") return;
    const epoch = ++this.epoch;
    this.setData({ loading: true, message: "" });
    try {
      const data = await this.api.profile();
      if (!this.active || epoch !== this.epoch) return;
      wx.disableAlertBeforeUnload?.();
      this.avatarBase64 = undefined;
      this.pendingKey = undefined;
      this.pendingBody = undefined;
      this.setData({
        profile: data.profile,
        options: data.audienceOptions.map((o) => ({
          ...o,
          label: { all: "都看", women: "女装", men: "男装" }[o.audience],
        })),
        nickname: data.profile.nickname,
        audience: data.profile.preferences.audience,
        commute: data.profile.preferences.scenes.includes("commute"),
        casual: data.profile.preferences.scenes.includes("casual"),
        avatarSrc: data.profile.avatarDataUrl ?? "",
        dirty: false,
      });
    } catch (e) {
      if (this.active && epoch === this.epoch)
        this.setData({ message: e instanceof Error ? e.message : "读取失败" });
    } finally {
      if (this.active && epoch === this.epoch) this.setData({ loading: false });
    }
  },
  async login() {
    await this.auth?.login();
    await this.load();
  },
  retry() {
    if (this.data.saving) return;
    if (this.data.dirty)
      wx.showModal({
        title: "重新读取资料",
        content: "这会放弃尚未保存的修改，读取最新资料。",
        confirmText: "重新读取",
        success: (result) => {
          if (result.confirm) void this.load();
        },
      });
    else void this.load();
  },
  onPullDownRefresh() {
    this.retry();
    wx.stopPullDownRefresh();
  },
  changeNickname(e) {
    this.setData({ nickname: e.detail.value, dirty: true });
    wx.enableAlertBeforeUnload?.({ message: "资料还未保存，返回会放弃修改。" });
  },
  changeAudience(e) {
    const audience = e.currentTarget.dataset.audience as S["UserAudience"];
    if (
      this.data.options.find((o) => o.audience === audience)?.enabled ||
      this.data.profile?.preferences.audience === audience
    ) {
      this.setData({ audience, dirty: true });
      wx.enableAlertBeforeUnload?.({ message: "偏好还未保存，返回会放弃修改。" });
    }
  },
  changeScene(e) {
    const key: unknown = e.currentTarget.dataset.scene;
    if (key === "commute" || key === "casual") {
      this.setData({ [key]: !this.data[key], dirty: true });
      wx.enableAlertBeforeUnload?.({ message: "偏好还未保存，返回会放弃修改。" });
    }
  },
  chooseAvatar(e) {
    const path = e.detail.avatarUrl,
      epoch = this.epoch;
    if (!path) return;
    wx.getFileSystemManager().readFile({
      filePath: path,
      encoding: "base64",
      success: (result) => {
        if (!this.active || epoch !== this.epoch) return;
        if (typeof result.data !== "string" || result.data.length > 349528) {
          this.setData({ message: "头像请使用256KB以内的图片。" });
          return;
        }
        this.avatarBase64 = result.data;
        this.setData({ avatarSrc: path, dirty: true, message: "" });
        wx.enableAlertBeforeUnload?.({ message: "头像还未保存，返回会放弃修改。" });
      },
      fail: () => {
        if (this.active && epoch === this.epoch)
          this.setData({ message: "头像读取失败，请重新选择。" });
      },
    });
  },
  removeAvatar() {
    this.avatarBase64 = null;
    this.setData({ avatarSrc: "", dirty: true });
    wx.enableAlertBeforeUnload?.({ message: "头像还未保存，返回会放弃修改。" });
  },
  async save(e) {
    if (typeof e?.detail?.value?.nickname === "string")
      this.setData({ nickname: e.detail.value.nickname });
    if (!this.data.profile || !this.api || this.data.saving) return;
    const body: S["UserProfileUpdate"] = {
      revision: this.data.profile.revision,
      nickname: this.data.nickname.trim(),
      preferences: {
        audience: this.data.audience,
        scenes: [
          ...(this.data.commute ? ["commute" as const] : []),
          ...(this.data.casual ? ["casual" as const] : []),
        ],
      },
      ...(this.avatarBase64 === undefined ? {} : { avatarBase64: this.avatarBase64 }),
    };
    const serialized = JSON.stringify(body);
    if (this.pendingBody !== serialized) {
      this.pendingBody = serialized;
      this.pendingKey = userOperationKey();
    }
    const epoch = this.epoch;
    this.setData({ saving: true, message: "" });
    try {
      await this.api.save(body, this.pendingKey!);
      if (this.active && epoch === this.epoch) {
        await this.load();
        if (this.active) this.setData({ message: "已保存，下次打开穿搭会使用新的偏好。" });
      }
    } catch (e) {
      if (this.active && epoch === this.epoch)
        this.setData({ message: e instanceof Error ? e.message : "保存失败，修改已保留。" });
    } finally {
      if (this.active) this.setData({ saving: false });
    }
  },
  back() {
    const leave = () => {
      wx.disableAlertBeforeUnload?.();
      personalBack(this.entry);
    };
    if (this.data.dirty)
      wx.showModal({
        title: "还未保存",
        content: "返回将放弃这次修改。",
        confirmText: "放弃修改",
        success: (r) => {
          if (r.confirm) leave();
        },
      });
    else leave();
  },
});
