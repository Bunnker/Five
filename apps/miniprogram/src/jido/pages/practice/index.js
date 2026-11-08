const { initialize } = require("../../lib/runtime");
const { GUIDED_THEMES } = require("../../lib/content");
Component({
  data: { themes: GUIDED_THEMES },
  methods: {
    onLoad() {
      initialize(wx);
    },
    breathe() {
      wx.navigateTo({ url: "/jido/pages/breathe/index" });
    },
    guided(e) {
      wx.navigateTo({ url: `/jido/pages/guided/index?id=${e.currentTarget.dataset.id}` });
    },
    ink() {
      wx.navigateTo({ url: "/jido/pages/ink/index" });
    },
  },
});
