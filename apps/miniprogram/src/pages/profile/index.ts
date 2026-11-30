import { personalEntry, personalBack, personalPageUrl } from "../../lib/personal-navigation";
import type { Entry } from "../../lib/content";
import type { components } from "@five/api-contract";
import { OUTFIT_PREFERENCE_CONFIRMATION_VERSION } from "@five/api-contract/user-account";
import { getWechatAuthSession } from "../../lib/wechat-auth-wx";
import type { WechatAuthSession } from "../../lib/wechat-auth";
import { UserAccountApi, userOperationKey } from "../../lib/user-account";
import {
  hasConfirmedOutfitPreference,
  isOutfitAudience,
  openOutfitSetupIfNeeded,
  OUTFIT_AUDIENCE_LABELS,
  type OutfitAudience,
} from "../../lib/outfit-preference";
type S = components["schemas"];
type Data = {
  mode: "profile" | "outfit" | "outfit-setup";
  profile: S["UserProfile"] | null;
  options: Array<{ audience: OutfitAudience; label: string }>;
  nickname: string;
  audience: OutfitAudience | null;
  sharedAudience: S["UserAudience"] | null;
  commute: boolean;
  casual: boolean;
  avatarSrc: string;
  message: string;
  loading: boolean;
  saving: boolean;
  dirty: boolean;
  needsOutfitConfirmation: boolean;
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
  displayProfile: (profile: S["UserProfile"]) => void;
  openAccountOutfits: () => void;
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
    mode: "profile",
    profile: null,
    options: [
      { audience: "women", label: OUTFIT_AUDIENCE_LABELS.women },
      { audience: "men", label: OUTFIT_AUDIENCE_LABELS.men },
    ],
    nickname: "",
    audience: null,
    sharedAudience: null,
    commute: false,
    casual: false,
    avatarSrc: "",
    message: "",
    loading: false,
    saving: false,
    dirty: false,
    needsOutfitConfirmation: false,
    loggedIn: false,
  },
  epoch: 0,
  active: false,
  onLoad(options) {
    this.entry = personalEntry(options);
    this.auth = getWechatAuthSession();
    this.api = new UserAccountApi(this.auth);
    const mode =
      options.section === "outfit" || options.section === "outfit-setup"
        ? options.section
        : "profile";
    this.setData({
      mode,
      sharedAudience: this.entry.followAccountAudience ? null : (this.entry.audience ?? null),
    });
    if (mode !== "profile") wx.setNavigationBarTitle({ title: "穿搭偏好" });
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
          audience: null,
          commute: false,
          casual: false,
          dirty: false,
          needsOutfitConfirmation: false,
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
    this.setData({
      profile: null,
      avatarSrc: "",
      nickname: "",
      audience: null,
      commute: false,
      casual: false,
      saving: false,
      needsOutfitConfirmation: false,
    });
  },
  onUnload() {
    this.active = false;
    this.epoch++;
    this.unsubscribe?.();
  },
  async load() {
    if (!this.active || !this.api || this.auth?.state.phase !== "authenticated") return;
    const epoch = ++this.epoch;
    this.setData({ loading: true, message: "" });
    try {
      const data = await this.api.profile();
      if (!this.active || epoch !== this.epoch) return;
      this.displayProfile(data.profile);
    } catch (e) {
      if (this.active && epoch === this.epoch)
        this.setData({ message: e instanceof Error ? e.message : "读取失败" });
    } finally {
      if (this.active && epoch === this.epoch) this.setData({ loading: false });
    }
  },
  displayProfile(profile) {
    wx.disableAlertBeforeUnload?.();
    this.avatarBase64 = undefined;
    this.pendingKey = undefined;
    this.pendingBody = undefined;
    const { audience, scenes } = profile.preferences;
    this.setData({
      profile,
      nickname: profile.nickname,
      audience: isOutfitAudience(audience) ? audience : null,
      commute: scenes.includes("commute"),
      casual: scenes.includes("casual"),
      avatarSrc: profile.avatarDataUrl ?? "",
      dirty: false,
      needsOutfitConfirmation: !hasConfirmedOutfitPreference(profile.preferences),
    });
  },
  async login() {
    const auth = this.auth;
    if (!auth) return;
    await auth.login();
    if (this.data.mode === "profile")
      await openOutfitSetupIfNeeded(auth, this.entry, () => this.active);
    if (this.active) await this.load();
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
    const audience: unknown = e.currentTarget.dataset.audience;
    if (isOutfitAudience(audience) && audience !== this.data.audience) {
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
  openAccountOutfits() {
    void wx.reLaunch({
      url: personalPageUrl("today", { ...this.entry, followAccountAudience: true }),
      fail: () => {
        if (this.active) this.setData({ message: "偏好已保存，点击保存偏好可重新打开当天穿搭。" });
      },
    });
  },
  async save(e) {
    if (typeof e?.detail?.value?.nickname === "string")
      this.setData({ nickname: e.detail.value.nickname });
    const {
      profile,
      audience,
      mode,
      nickname,
      commute,
      casual,
      dirty,
      saving,
      needsOutfitConfirmation,
      sharedAudience,
    } = this.data;
    const confirming = mode !== "profile" && needsOutfitConfirmation;
    const switchFromShare =
      mode !== "profile" && sharedAudience !== null && sharedAudience !== audience;
    if (!profile || !this.api || saving || (mode !== "profile" && !audience)) return;
    if (!dirty && !confirming && mode !== "outfit-setup") {
      if (switchFromShare) this.openAccountOutfits();
      return;
    }
    const body: S["UserProfileUpdate"] = {
      revision: profile.revision,
      nickname: mode === "profile" ? nickname.trim() : profile.nickname,
      ...(mode !== "profile" && audience
        ? {
            preferences: {
              audience,
              ...(confirming
                ? { audienceConfirmationVersion: OUTFIT_PREFERENCE_CONFIRMATION_VERSION }
                : {}),
              scenes: [
                ...(commute ? ["commute" as const] : []),
                ...(casual ? ["casual" as const] : []),
              ],
            },
          }
        : {}),
      ...(mode === "profile" && this.avatarBase64 !== undefined
        ? { avatarBase64: this.avatarBase64 }
        : {}),
    };
    const serialized = JSON.stringify(body);
    if (this.pendingBody !== serialized) {
      this.pendingBody = serialized;
      this.pendingKey = userOperationKey();
    }
    const epoch = this.epoch;
    this.setData({ saving: true, message: "" });
    try {
      const result = await this.api.save(body, this.pendingKey!);
      if (this.active && epoch === this.epoch) {
        if (mode !== "profile" && result.profile.preferences.audience !== audience)
          throw new Error("穿搭偏好未切换，请重新读取后再试。");
        if (confirming && !hasConfirmedOutfitPreference(result.profile.preferences))
          throw new Error("穿搭偏好还未确认，请重试。");
        this.displayProfile(result.profile);
        if (switchFromShare) {
          this.openAccountOutfits();
        } else if (mode === "outfit-setup") {
          personalBack(this.entry);
        } else {
          this.setData({ message: mode === "profile" ? "个人资料已保存。" : "穿搭偏好已保存。" });
        }
      }
    } catch (e) {
      if (this.active && epoch === this.epoch)
        this.setData({ message: e instanceof Error ? e.message : "保存失败，修改已保留。" });
    } finally {
      if (this.active && epoch === this.epoch) this.setData({ saving: false });
    }
  },
  back() {
    if (this.data.saving) return;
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
