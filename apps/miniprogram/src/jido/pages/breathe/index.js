const { initialize } = require("../../lib/runtime");
const { createSoundscape } = require("../../lib/soundscape");
const { backToPractice } = require("../../lib/navigation");
Component({
  data: {
    running: true,
    phase: "吸气",
    elapsed: "00:00",
    cycles: 0,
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
      this.pause();
    },
  },
  methods: {
    onLoad() {
      initialize(wx);
      this.interrupted = () => this.pause();
      if (wx.onAudioInterruptionBegin) wx.onAudioInterruptionBegin(this.interrupted);
      this.elapsedMs = 0;
      this.begin();
    },
    begin() {
      this.stopTimer();
      this.lastTick = Date.now();
      this.timer = setInterval(() => {
        const now = Date.now();
        this.elapsedMs += now - this.lastTick;
        this.lastTick = now;
        const seconds = Math.floor(this.elapsedMs / 1000);
        this.setData({
          phase: seconds % 10 < 4 ? "吸气" : "呼气",
          elapsed: `${String(Math.floor(seconds / 60)).padStart(2, "0")}:${String(seconds % 60).padStart(2, "0")}`,
          cycles: Math.floor(seconds / 10),
        });
      }, 250);
    },
    stopTimer() {
      clearInterval(this.timer);
      this.timer = null;
    },
    pause() {
      this.stopTimer();
      if (this.sound) this.sound.pause();
      this.setData({ soundOn: false });
      this.setData({ running: false });
    },
    toggle() {
      if (this.data.running) this.pause();
      else {
        this.setData({ running: true });
        this.begin();
      }
    },
    toggleSound() {
      if (!this.sound)
        this.sound = createSoundscape(wx, {
          error: (soundError) => this.setData({ soundError, soundOn: false }),
        });
      const soundOn = !this.data.soundOn;
      this.setData({ soundOn, soundError: "" });
      if (soundOn) this.sound.start("water-flow");
      else this.sound.pause();
    },
    dispose() {
      this.stopTimer();
      if (this.sound) this.sound.dispose();
      this.sound = null;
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
