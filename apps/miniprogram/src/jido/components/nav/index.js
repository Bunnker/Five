const { leave, isEntry } = require("../../lib/navigation");
Component({
  properties: { title: String, back: Boolean },
  data: { statusTop: 20, rightInset: 100, barHeight: 44 },
  lifetimes: {
    attached() {
      const info = wx.getWindowInfo ? wx.getWindowInfo() : wx.getSystemInfoSync();
      const menu = wx.getMenuButtonBoundingClientRect();
      const statusTop = info.statusBarHeight || 20;
      this.setData({
        statusTop,
        rightInset: Math.max(96, info.windowWidth - menu.left + 12),
        barHeight: Math.max(44, (menu.top - statusTop) * 2 + menu.height),
      });
    },
  },
  methods: {
    goBack() {
      const pages = getCurrentPages(),
        current = pages[pages.length - 1];
      if (pages.length <= 1 || isEntry(current.route || "")) leave();
      else wx.navigateBack();
    },
  },
});
