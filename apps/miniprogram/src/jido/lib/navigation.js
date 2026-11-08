const config = require("../config");
const { conversation } = require("./conversation");
const { state } = require("./runtime");
const ENTRIES = ["/jido/pages/say/index", "/jido/pages/practice/index"];
const FLOW = ["say", "response", "practice", "breathe", "guided", "ink"].map(
  (name) => "/jido/pages/" + name + "/index",
);
function route(page) {
  const value = page.route || "";
  return value.startsWith("/") ? value : "/" + value;
}
function isEntry(value) {
  return ENTRIES.includes(value.startsWith("/") ? value : "/" + value);
}
function returnHome() {
  if (config.hostHome) wx.reLaunch({ url: config.hostHome });
  else wx.showToast({ title: "请从小程序首页进入", icon: "none" });
}
function leave() {
  conversation.clear();
  state.turn = null;
  state.continueSay = false;
  const pages = getCurrentPages(),
    first = pages.findIndex((page) => FLOW.includes(route(page)));
  if (first > 0) wx.navigateBack({ delta: pages.length - first, fail: returnHome });
  else returnHome();
}
function backToPractice() {
  const pages = getCurrentPages();
  const index = pages.findIndex((page) => route(page) === "/jido/pages/practice/index");
  const fallback = () => wx.redirectTo({ url: "/jido/pages/practice/index", fail: returnHome });
  if (index >= 0 && index < pages.length - 1)
    wx.navigateBack({ delta: pages.length - index - 1, fail: fallback });
  else fallback();
}
module.exports = { leave, isEntry, backToPractice };
