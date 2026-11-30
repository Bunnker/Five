import { personalBack } from "../../lib/personal-navigation";
import type { components } from "@five/api-contract";
import { getWechatAuthSession } from "../../lib/wechat-auth-wx";
import type { WechatAuthSession } from "../../lib/wechat-auth";
import { UserAccountApi, userOperationKey } from "../../lib/user-account";
import { loadContent, type Transport, normalizeEntry, type Entry } from "../../lib/content";
import { apiOrigin } from "../../config";
import { openOutfitSetupIfNeeded } from "../../lib/outfit-preference";
type S = components["schemas"];
type Row = S["UserFeedback"] & { statusLabel: string };
const transport: Transport = (path) =>
  new Promise((resolve, reject) =>
    wx.request({
      url: apiOrigin + path,
      method: "GET",
      success: (r) =>
        resolve({ status: r.statusCode, data: r.data, headers: r.header, elapsedMs: 0 }),
      fail: reject,
    }),
  );
type Data = {
  loggedIn: boolean;
  loading: boolean;
  saving: boolean;
  message: string;
  date: string;
  version: string;
  lookId: string | null;
  body: string;
  category: "content_error" | "product_feedback";
  items: Row[];
  nextOffset: number | null;
};
type Methods = {
  api?: UserAccountApi;
  auth?: WechatAuthSession;
  unsubscribe?: () => void;
  active: boolean;
  epoch: number;
  entry?: Entry;
  pendingBody?: string;
  pendingKey?: string;
  load: (more?: boolean) => Promise<void>;
  login: () => Promise<void>;
  submit: () => Promise<void>;
  edit: (e: WechatMiniprogram.CustomEvent<{ value: string }>) => void;
  category: (e: WechatMiniprogram.TouchEvent) => void;
  back: () => void;
  more: () => void;
};
Page<Data, Methods>({
  data: {
    loggedIn: false,
    loading: false,
    saving: false,
    message: "",
    date: "",
    version: "",
    lookId: null,
    body: "",
    category: "product_feedback",
    items: [],
    nextOffset: null,
  },
  active: false,
  epoch: 0,
  onLoad(options) {
    this.auth = getWechatAuthSession();
    this.api = new UserAccountApi(this.auth);
    this.entry = normalizeEntry(options) ?? {};
  },
  onShow() {
    this.active = true;
    this.unsubscribe?.();
    this.unsubscribe = this.auth?.subscribe((s) => {
      if (s.phase !== "authenticated") {
        this.epoch++;
        this.setData({ loggedIn: false, items: [], body: "", saving: false });
      } else this.setData({ loggedIn: true });
    });
    void this.auth?.restore().then(() => this.load());
  },
  onHide() {
    this.active = false;
    this.epoch++;
    this.unsubscribe?.();
    this.setData({ items: [], body: "", version: "", date: "", lookId: null });
  },
  onUnload() {
    this.active = false;
    this.epoch++;
    this.unsubscribe?.();
  },
  async load(more = false) {
    if (!this.api || this.auth?.state.phase !== "authenticated") return;
    const epoch = ++this.epoch;
    this.setData({ loading: true, message: "" });
    try {
      const [rows, content] = await Promise.all([
        this.api.feedback(more ? (this.data.nextOffset ?? 0) : 0),
        more ? Promise.resolve(null) : loadContent(this.entry ?? {}, transport, apiOrigin),
      ]);
      if (!this.active || epoch !== this.epoch) return;
      this.setData({
        items: [
          ...(more ? this.data.items : []),
          ...rows.items.map((r) => ({
            ...r,
            statusLabel: { received: "待处理", in_progress: "处理中", resolved: "已解决" }[
              r.status
            ],
          })),
        ],
        nextOffset: rows.nextOffset,
        ...(content?.ok
          ? {
              date: content.view.date,
              version: content.view.version,
              lookId: this.entry?.lookId ?? null,
            }
          : {}),
      });
      if (content && !content.ok)
        this.setData({ message: "当前内容暂不可用，暂时不能关联新的反馈；已有记录仍可查看。" });
    } catch (e) {
      if (this.active && epoch === this.epoch)
        this.setData({ message: e instanceof Error ? e.message : "读取失败" });
    } finally {
      if (this.active && epoch === this.epoch) this.setData({ loading: false });
    }
  },
  async login() {
    const auth = this.auth;
    if (!auth) return;
    await auth.login();
    await openOutfitSetupIfNeeded(auth, this.entry, () => this.active);
    await this.load();
  },
  onPullDownRefresh() {
    void this.load().finally(() => wx.stopPullDownRefresh());
  },
  edit(e) {
    this.setData({ body: e.detail.value });
    if (e.detail.value.trim())
      wx.enableAlertBeforeUnload?.({ message: "反馈还未提交，返回会放弃内容。" });
    else wx.disableAlertBeforeUnload?.();
  },
  category(e) {
    const v = e.currentTarget.dataset.value;
    if (v === "content_error" || v === "product_feedback") this.setData({ category: v });
  },
  back() {
    if (this.data.saving) return;
    const leave = () => {
      wx.disableAlertBeforeUnload?.();
      personalBack(this.entry);
    };
    if (this.data.body.trim())
      wx.showModal({
        title: "反馈还未提交",
        content: "返回会放弃这次填写的内容。",
        confirmText: "放弃内容",
        success: (r) => {
          if (r.confirm) leave();
        },
      });
    else leave();
  },
  more() {
    void this.load(true);
  },
  async submit() {
    if (!this.api || this.data.saving || !this.data.body.trim() || !this.data.version) return;
    const input: S["UserFeedbackCreate"] = {
      category: this.data.category,
      message: this.data.body.trim(),
      fortuneDate: this.data.date,
      contentVersion: this.data.version,
      lookId: this.data.lookId,
    };
    const serialized = JSON.stringify(input);
    if (this.pendingBody !== serialized) {
      this.pendingBody = serialized;
      this.pendingKey = userOperationKey();
    }
    const epoch = this.epoch;
    this.setData({ saving: true, message: "" });
    try {
      await this.api.submitFeedback(input, this.pendingKey!);
      if (this.active && epoch === this.epoch) {
        this.pendingBody = undefined;
        this.pendingKey = undefined;
        this.setData({ body: "" });
        wx.disableAlertBeforeUnload?.();
        await this.load();
        if (this.active) this.setData({ message: "反馈已收到，处理结果会显示在下方记录中。" });
      }
    } catch (e) {
      if (this.active && epoch === this.epoch)
        this.setData({ message: e instanceof Error ? e.message : "提交失败，内容已保留。" });
    } finally {
      if (this.active) this.setData({ saving: false });
    }
  },
});
