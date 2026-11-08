const { initialize } = require("../../lib/runtime");
const { GUIDED_THEMES } = require("../../lib/content");
const { createNarrator } = require("../../lib/narrator");
const { createSoundscape } = require("../../lib/soundscape");
const { isServiceUrl } = require("../../lib/service-url");
const config = require("../../config");
const { backToPractice } = require("../../lib/navigation");
Component({
  data: {
    theme: GUIDED_THEMES[0],
    phase: "ready",
    index: 0,
    step: GUIDED_THEMES[0].steps[0],
    voiceError: "",
    preview: config.preview,
    soundOn: false,
    soundError: "",
  },
  lifetimes: {
    detached() {
      this.dispose();
    },
  },
  pageLifetimes: {
    hide() {
      if (this.data.phase === "running") this.pause();
      else this.pauseSound();
    },
  },
  methods: {
    onLoad(options) {
      initialize(wx);
      const theme = GUIDED_THEMES.find((t) => t.id === options.id) || GUIDED_THEMES[0];
      this.setData({ theme, step: theme.steps[0] });
      this.prepareNarration();
      this.interrupted = () => {
        if (this.data.phase === "running") this.pause();
        else this.pauseSound();
      };
      if (wx.onAudioInterruptionBegin) wx.onAudioInterruptionBegin(this.interrupted);
    },
    prepareNarration() {
      this.voiceAvailable = false;
      if (config.preview) return;
      if (!isServiceUrl(wx, config.apiBaseUrl)) {
        this.setData({ voiceError: "引导声服务尚未配置，可以先跟随文字。" });
        return;
      }
      this.voiceAvailable = true;
      this.narrator = createNarrator(
        wx,
        config.apiBaseUrl,
        {
          started: () => this.setData({ voiceError: "" }),
          playing: (speaking) => {
            this.speaking = speaking;
            if (this.sound) this.sound.duck(speaking);
          },
          segmentEnded: () => {
            this.voiceDone = true;
            this.maybeAdvance();
          },
          complete() {},
          error: (voiceError) => {
            this.voiceAvailable = false;
            this.setData({ voiceError });
            this.voiceDone = true;
            this.maybeAdvance();
          },
          waiting: () => this.setData({ voiceError: "引导声还在准备，可以先跟随文字。" }),
        },
        { manual: true, paused: true },
      );
      this.data.theme.steps.forEach((step, index) =>
        this.narrator.append({ text: step.text, index }),
      );
      this.narrator.end();
    },
    dispose() {
      clearTimeout(this.timer);
      if (this.narrator) this.narrator.dispose();
      this.narrator = null;
      if (this.sound) this.sound.dispose();
      this.sound = null;
      this.setData({ soundOn: false });
    },
    start() {
      if (this.data.phase !== "ready") return;
      this.setData({ phase: "running", index: 0 });
      this.showStep();
    },
    showStep() {
      clearTimeout(this.timer);
      const step = this.data.theme.steps[this.data.index];
      if (!step) {
        this.dispose();
        this.setData({ phase: "completed" });
        return;
      }
      this.setData({ step });
      this.remaining = step.seconds * 1000;
      this.stepTimedOut = false;
      this.voiceDone = !this.voiceAvailable;
      if (this.voiceAvailable) this.narrator.playNext();
      this.schedule();
    },
    maybeAdvance() {
      if (this.stepTimedOut && this.voiceDone && this.data.phase === "running") {
        this.setData({ index: this.data.index + 1 });
        this.showStep();
      }
    },
    schedule() {
      this.due = Date.now() + this.remaining;
      this.timer = setTimeout(() => {
        this.stepTimedOut = true;
        this.maybeAdvance();
      }, this.remaining);
    },
    pause() {
      clearTimeout(this.timer);
      this.remaining = Math.max(0, this.due - Date.now());
      this.setData({ phase: "paused" });
      this.pauseSound();
      if (this.narrator) this.narrator.pause();
    },
    resume() {
      this.setData({ phase: "running" });
      if (!this.stepTimedOut) this.schedule();
      if (this.narrator) this.narrator.resume();
      this.maybeAdvance();
    },
    pauseSound() {
      if (this.sound) this.sound.pause();
      this.setData({ soundOn: false });
    },
    toggleSound() {
      if (this.data.soundOn) {
        this.pauseSound();
        return;
      }
      if (!this.sound)
        this.sound = createSoundscape(wx, {
          error: (soundError) => this.setData({ soundError, soundOn: false }),
        });
      this.sound.duck(!!this.speaking);
      this.setData({ soundOn: true, soundError: "" });
      this.sound.start(this.data.theme.scene);
    },
    finish() {
      this.dispose();
      backToPractice();
    },
    onUnload() {
      this.dispose();
      if (wx.offAudioInterruptionBegin) wx.offAudioInterruptionBegin(this.interrupted);
    },
  },
});
