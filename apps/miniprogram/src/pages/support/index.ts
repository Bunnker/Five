import { personalEntry, personalPageUrl, personalBack } from "../../lib/personal-navigation";
import type { Entry } from "../../lib/content";
const questions = [
  {
    title: "怎样收藏喜欢的穿搭？",
    answer:
      "打开穿搭详情，点击“收藏这套穿搭”。登录后，收藏会跟随微信账号保存，可在“我的收藏”查看或取消。",
  },
  {
    title: "怎样更改穿搭偏好？",
    answer: "登录后，可在「我的 → 设置 → 穿搭偏好」选择女装或男装。偏好会随微信账号保存。",
  },
  {
    title: "穿搭偏好会改变每天的五行配色吗？",
    answer:
      "不会。男装、女装只用于筛选穿搭，通勤、休闲用于优先排序，完整五档配色保持一致。图片不足时会提示实际数量。",
  },
  {
    title: "为什么收藏的穿搭暂不可用？",
    answer:
      "原内容更新、下线或过期后，不再展示旧图片。可以返回所选日期查看当前可用穿搭，也可以取消旧收藏。",
  },
  {
    title: "怎样查看反馈处理结果？",
    answer:
      "进入“意见反馈与记录”，登录后可以查看自己的反馈状态及处理答复。内容问题会关联你当前查看的日期和版本。",
  },
];
type Data = {
  section: "help" | "about" | "privacy";
  questions: typeof questions;
  opened: number;
  date: string;
};
type Methods = {
  entry?: Entry;
  toggle: (e: WechatMiniprogram.TouchEvent) => void;
  back: () => void;
  feedback: () => void;
  guide: (event: WechatMiniprogram.TouchEvent) => void;
};
Page<Data, Methods>({
  data: { section: "help", questions, opened: -1, date: "" },
  onLoad(options) {
    this.entry = personalEntry(options);
    const section =
      options.section === "about" || options.section === "privacy" ? options.section : "help";
    this.setData({ section, date: this.entry.fortuneDate ?? "" });
    wx.setNavigationBarTitle({
      title: { help: "使用帮助", about: "关于每日五行", privacy: "隐私说明" }[section],
    });
  },
  toggle(e) {
    const index = Number(e.currentTarget.dataset.index);
    if (Number.isInteger(index) && index >= 0 && index < questions.length)
      this.setData({ opened: this.data.opened === index ? -1 : index });
  },
  back() {
    personalBack(this.entry);
  },
  guide(event) {
    const mode = event.currentTarget.dataset.mode === "intro" ? "intro" : "add";
    const query = this.entry?.fortuneDate
      ? `&fortuneDate=${encodeURIComponent(this.entry.fortuneDate)}`
      : "";
    void wx.navigateTo({ url: `/pages/today/index?guide=${mode}${query}` });
  },
  feedback() {
    void wx.navigateTo({ url: personalPageUrl("feedback", this.entry) });
  },
  onPullDownRefresh() {
    wx.stopPullDownRefresh();
  },
});
