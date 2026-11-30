import type { components } from "@five/api-contract";
import { getWechatAuthSession } from "../../lib/wechat-auth-wx";
import type { WechatAuthSession, WechatAuthState } from "../../lib/wechat-auth";
import { UserAccountApi, userOperationKey } from "../../lib/user-account";
import { personalEntry, personalPageUrl, personalBack } from "../../lib/personal-navigation";
import type { Entry } from "../../lib/content";
import {
  isOutfitAudience,
  openOutfitSetupIfNeeded,
  OUTFIT_AUDIENCE_LABELS,
} from "../../lib/outfit-preference";
type S = components["schemas"];
type Data = {
  phase: WechatAuthState["phase"];
  ready: boolean;
  loading: boolean;
  working: boolean;
  message: string;
  deletionRequested: boolean;
  reason: string;
  outfitPreferenceLabel: string;
};
type Methods = {
  auth?: WechatAuthSession;
  api?: UserAccountApi;
  entry?: Entry;
  revision?: number;
  active: boolean;
  epoch: number;
  unsubscribe?: () => void;
  pendingKey?: string;
  pendingBody?: string;
  load: () => Promise<void>;
  login: () => Promise<void>;
  logout: () => Promise<void>;
  deletion: () => void;
  reasonInput: (e: WechatMiniprogram.CustomEvent<{ value: string }>) => void;
  profile: () => void;
  outfitPreference: () => void;
  privacy: () => void;
  back: () => void;
};
Page<Data, Methods>({
  data: {
    phase: "anonymous",
    ready: false,
    loading: false,
    working: false,
    message: "",
    deletionRequested: false,
    reason: "",
    outfitPreferenceLabel: "",
  },
  active: false,
  epoch: 0,
  onLoad(options) {
    this.entry = personalEntry(options);
    this.auth = getWechatAuthSession();
    this.api = new UserAccountApi(this.auth);
  },
  onShow() {
    this.active = true;
    this.unsubscribe?.();
    this.setData({ working: false });
    this.unsubscribe = this.auth?.subscribe((s) => {
      this.setData({ phase: s.phase, message: s.message });
      if (s.phase !== "authenticated") {
        this.epoch++;
        this.revision = undefined;
        this.pendingBody = undefined;
        this.pendingKey = undefined;
        this.setData({
          reason: "",
          deletionRequested: false,
          ready: false,
          loading: false,
          outfitPreferenceLabel: "",
        });
      }
    });
    void this.auth?.restore().then(() => this.load());
  },
  onHide() {
    this.active = false;
    this.epoch++;
    this.unsubscribe?.();
    this.revision = undefined;
    this.setData({ reason: "", deletionRequested: false, ready: false, outfitPreferenceLabel: "" });
  },
  onUnload() {
    this.active = false;
    this.epoch++;
    this.unsubscribe?.();
  },
  async load() {
    if (!this.active || this.auth?.state.phase !== "authenticated" || !this.api) return;
    const epoch = ++this.epoch;
    this.setData({ loading: true, ready: false, message: "" });
    try {
      const r = await this.api.profile();
      if (!this.active || epoch !== this.epoch) return;
      this.revision = r.profile.revision;
      const audience = r.profile.preferences.audience;
      this.setData({
        ready: true,
        deletionRequested: r.profile.deletionRequestedAt !== null,
        outfitPreferenceLabel: isOutfitAudience(audience)
          ? OUTFIT_AUDIENCE_LABELS[audience]
          : "未选择",
      });
    } catch (e) {
      if (this.active && epoch === this.epoch)
        this.setData({ message: e instanceof Error ? e.message : "账号状态读取失败，请重试。" });
    } finally {
      if (this.active && epoch === this.epoch) this.setData({ loading: false });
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
    await this.auth?.logout();
    if (this.active) {
      this.setData({ working: false, message: this.auth?.state.message ?? "" });
      if (this.auth?.state.phase === "anonymous") personalBack(this.entry);
    }
  },
  reasonInput(e) {
    this.setData({ reason: e.detail.value });
  },
  deletion() {
    if (this.revision === undefined || !this.api || this.data.working) return;
    const cancel = this.data.deletionRequested;
    const epoch = this.epoch;
    const revision = this.revision;
    wx.showModal({
      title: cancel ? "撤回注销申请" : "申请注销账号",
      content: cancel
        ? "撤回后继续正常使用账号。"
        : "管理员处理后将清除头像昵称、偏好、收藏及关联反馈；处理前可以撤回申请。",
      confirmText: cancel ? "确认撤回" : "提交申请",
      success: (r) => {
        if (!r.confirm || !this.active || epoch !== this.epoch) return;
        this.setData({ working: true, message: "" });
        const body: S["UserAccountRequest"] = {
          revision,
          action: cancel ? "cancel_deletion" : "request_deletion",
          reason: this.data.reason.trim() || "用户主动申请",
        };
        const serialized = JSON.stringify(body);
        if (this.pendingBody !== serialized) {
          this.pendingBody = serialized;
          this.pendingKey = userOperationKey();
        }
        void this.api!.account(body, this.pendingKey!)
          .then(() => {
            if (this.active && epoch === this.epoch) {
              this.setData({ reason: "" });
              return this.load();
            }
          })
          .catch((e) => {
            if (this.active && epoch === this.epoch)
              this.setData({ message: e instanceof Error ? e.message : "申请未完成，请重试。" });
          })
          .finally(() => {
            if (this.active) this.setData({ working: false });
          });
      },
    });
  },
  profile() {
    void wx.navigateTo({ url: personalPageUrl("profile", this.entry) });
  },
  outfitPreference() {
    void wx.navigateTo({ url: personalPageUrl("profile", this.entry, "outfit") });
  },
  privacy() {
    void wx.navigateTo({ url: personalPageUrl("support", this.entry, "privacy") });
  },
  back() {
    personalBack(this.entry);
  },
  onPullDownRefresh() {
    void this.load().finally(() => wx.stopPullDownRefresh());
  },
});
