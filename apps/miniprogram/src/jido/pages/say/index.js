const { state, initialize, getVoiceInput } = require("../../lib/runtime");
const config = require("../../config");
const { conversation } = require("../../lib/conversation");
Component({
  data: {
    draft: "",
    canSend: false,
    emotion: "",
    voiceState: "idle",
    voiceError: "",
    submitting: false,
    keyboardHeight: 0,
    preview: config.preview,
    emotions: [
      { id: "anxiety", label: "焦虑" },
      { id: "sadness", label: "难过" },
      { id: "loneliness", label: "孤独" },
      { id: "workPressure", label: "压力" },
      { id: "confusion", label: "迷茫" },
      { id: "insomnia", label: "睡不着" },
    ],
  },
  lifetimes: {
    detached() {
      this.cancelVoice();
    },
  },
  pageLifetimes: {
    hide() {
      this.cancelVoice();
    },
  },
  methods: {
    onLoad() {
      initialize(wx);
      conversation.clear();
    },
    onShow() {
      if (state.continueSay) {
        state.continueSay = false;
        this.setData({ draft: "", canSend: false, emotion: "", submitting: false });
      }
      this.setData({ submitting: false });
    },
    onUnload() {
      this.cancelVoice();
      conversation.clear();
      state.turn = null;
      state.continueSay = false;
    },
    voice() {
      if (config.preview || this.data.voiceState !== "idle") return;
      this.voicePrefix = this.data.draft.trim();
      this.setData({ voiceError: "", emotion: "" });
      wx.hideKeyboard();
      this.voiceInput = getVoiceInput(wx);
      this.voiceInput.start(config.apiBaseUrl, {
        state: (voiceState) => this.setData({ voiceState }),
        text: (text) => {
          const draft = (this.voicePrefix + (this.voicePrefix ? " " : "") + text).slice(0, 500);
          this.setData({ draft, canSend: !!draft.trim() });
        },
        error: (voiceError) => this.setData({ voiceError }),
      });
    },
    stopVoice() {
      if (this.voiceInput) this.voiceInput.stop();
    },
    cancelVoice() {
      if (this.voiceInput) this.voiceInput.cancel();
    },
    input(e) {
      const draft = e.detail.value.slice(0, 500);
      this.setData({ draft, canSend: !!draft.trim(), emotion: "" });
    },
    keyboard(e) {
      this.setData({ keyboardHeight: Math.max(0, e.detail.height || 0) });
    },
    choose(e) {
      if (this.data.voiceState !== "idle") return;
      const { id, label } = e.currentTarget.dataset;
      this.setData({ emotion: id, draft: `此刻，我有些${label}。`, canSend: true });
    },
    submit() {
      const text = this.data.draft.trim();
      if (!text || this.data.submitting || this.data.voiceState !== "idle") return;
      this.setData({ submitting: true });
      state.turn = { text, emotion: this.data.emotion, ...conversation.snapshot() };
      wx.hideKeyboard();
      wx.navigateTo({
        url: "/jido/pages/response/index",
        fail: () => this.setData({ submitting: false }),
      });
    },
  },
});
