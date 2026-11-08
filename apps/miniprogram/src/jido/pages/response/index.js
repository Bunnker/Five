const { leave } = require("../../lib/navigation");
const { state, initialize } = require("../../lib/runtime");
const config = require("../../config");
const { createSoundscape, VISUAL_AUDIO, SCENES } = require("../../lib/soundscape");
const { EMOTION_VISUAL } = require("../../lib/content");
const { conversation } = require("../../lib/conversation");
const { requestJourney } = require("../../lib/journey");
const { createNarrator } = require("../../lib/narrator");
const { previewResponse } = require("../../lib/preview");
const VALID_SCENES = [
  "creek",
  "rain-leaf",
  "ink-mountain",
  "mist-path",
  "forest-dawn",
  "lamp-light",
  "moonlight",
];
Component({
  data: {
    preview: config.preview,
    visual: "lamp-light",
    segments: [],
    currentText: "",
    currentSource: "",
    quote: false,
    complete: false,
    paused: false,
    textOnly: config.preview,
    error: "",
    voiceError: "",
    phaseLabel: "先在这里停一停",
    hidden: false,
    crisis: false,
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
      this.setData({ hidden: true, paused: true });
      if (this.narrator) this.narrator.pause();
      this.pauseSound();
    },
    show() {
      this.setData({ hidden: false });
    },
  },
  methods: {
    onLoad() {
      initialize(wx);
      this.interrupted = () => {
        this.setData({ paused: true });
        if (this.narrator) this.narrator.pause();
        this.pauseSound();
      };
      if (wx.onAudioInterruptionBegin) wx.onAudioInterruptionBegin(this.interrupted);
      this.turn = state.turn;
      this.start();
    },
    onUnload() {
      this.dispose();
      if (wx.offAudioInterruptionBegin) wx.offAudioInterruptionBegin(this.interrupted);
    },
    dispose() {
      this.alive = false;
      this.generation = (this.generation || 0) + 1;
      if (this.cancel) this.cancel();
      if (this.narrator) this.narrator.dispose();
      this.cancel = null;
      this.narrator = null;
      if (this.sound) this.sound.dispose();
      this.sound = null;
      this.speaking = false;
    },
    start() {
      this.dispose();
      this.alive = true;
      const generation = this.generation;
      const active = () => this.alive && this.generation === generation;
      this.recorded = false;
      this.continuing = false;
      this.pending = "";
      this.pendingPhase = "empathy";
      this.audioScene = "";
      this.sceneChosen = false;
      this.streamDone = false;
      const visual =
        (this.turn &&
          (EMOTION_VISUAL[this.turn.emotion] ||
            (VALID_SCENES.includes(this.turn.visual) ? this.turn.visual : null))) ||
        this.data.visual;
      this.audioScene =
        this.turn && !EMOTION_VISUAL[this.turn.emotion] && SCENES.includes(this.turn.audio)
          ? this.turn.audio
          : VISUAL_AUDIO[visual];
      this.setData({
        visual,
        segments: [],
        currentText: "",
        currentSource: "",
        quote: false,
        complete: false,
        error: "",
        voiceError: "",
        paused: false,
        textOnly: config.preview,
        crisis: false,
        soundOn: false,
        soundError: "",
      });
      if (!this.turn) {
        this.setData({ error: "先说说这一刻的感受，再来听回应。" });
        return;
      }
      if (config.preview) {
        const sample = previewResponse(this.turn);
        this.setData({ visual: sample.visual, segments: sample.segments, complete: true });
        return;
      }
      this.narrator = createNarrator(wx, config.apiBaseUrl, {
        started: (segment) => {
          if (active())
            this.setData({
              currentText: segment.text,
              currentSource: segment.source || "",
              quote: segment.phase === "quote",
              voiceError: "",
            });
        },
        complete: () => {
          if (active()) this.setData({ complete: true });
        },
        error: (voiceError) => {
          if (active()) this.setData({ voiceError, textOnly: true, complete: !!this.streamDone });
        },
        playing: (speaking) => {
          if (active()) {
            this.speaking = speaking;
            if (this.sound) this.sound.duck(speaking);
          }
        },
        waiting: () => {
          if (active()) this.setData({ voiceError: "朗读还在准备，可以先看文字，或再等一会儿。" });
        },
      });
      try {
        this.cancel = requestJourney(wx, config.apiBaseUrl, this.turn, {
          event: (event, data) => {
            if (!active()) return;
            if (event === "safety_alert" && data.category === "crisis") {
              this.narrator.dispose();
              this.pauseSound();
              this.pending = "";
              this.pendingPhase = "comfort";
              this.setData({
                crisis: true,
                textOnly: true,
                visual: "moonlight",
                phaseLabel: "先照顾此刻的安全",
                segments: [],
                currentText: "",
                currentSource: "",
                quote: false,
                complete: false,
              });
              return;
            }
            if (this.data.crisis && (event === "scene_directive" || event === "quote")) return;
            if (
              event === "scene_directive" &&
              !this.sceneChosen &&
              VALID_SCENES.includes(data.visual)
            ) {
              this.sceneChosen = true;
              this.audioScene = SCENES.includes(data.audio)
                ? data.audio
                : VISUAL_AUDIO[data.visual];
              this.setData({ visual: data.visual });
              if (this.sound && this.data.soundOn) this.sound.start(this.audioScene);
            }
            if (event === "quote") {
              this.flush();
              this.append({ text: data.text, phase: "quote", source: data.source });
            }
            if (event === "reply_delta") {
              if (data.phase && data.phase !== this.pendingPhase) this.flush();
              this.pendingPhase = data.phase || this.pendingPhase;
              this.pending += data.text || "";
              const matches = this.pending.match(/[^。！？!?；;]+[。！？!?；;]/g) || [];
              matches.forEach((text) => {
                this.append({ text, phase: this.pendingPhase });
                this.pending = this.pending.slice(text.length);
              });
            }
            if (event === "done") {
              this.flush();
              if (!this.data.segments.length) throw new Error("这次回应没有完整收到，请重试。");
              this.streamDone = true;
              this.narrator.end();
              if (this.data.textOnly) this.setData({ complete: true });
            }
          },
          error: (error) => {
            if (active()) {
              this.narrator.dispose();
              this.setData({ error, textOnly: true, complete: false });
            }
          },
        });
      } catch (e) {
        this.narrator.dispose();
        this.setData({ error: e.message, textOnly: true });
      }
    },
    flush() {
      if (this.pending.trim()) this.append({ text: this.pending.trim(), phase: this.pendingPhase });
      this.pending = "";
    },
    append(segment) {
      this.setData({ segments: this.data.segments.concat(segment) });
      if (!this.data.currentText)
        this.setData({
          currentText: segment.text,
          currentSource: segment.source || "",
          quote: segment.phase === "quote",
        });
      if (!this.data.textOnly) this.narrator.append(segment);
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
      this.sound.start(this.audioScene || VISUAL_AUDIO[this.data.visual]);
    },
    togglePause() {
      const paused = !this.data.paused;
      this.setData({ paused });
      if (this.narrator) {
        if (paused) {
          this.narrator.pause();
          this.pauseSound();
        } else this.narrator.resume();
      }
    },
    onlyText() {
      if (this.narrator) this.narrator.dispose();
      this.setData({ textOnly: true, complete: !!this.streamDone });
    },
    again() {
      if (!this.data.complete || this.data.error || this.data.crisis || this.continuing) return;
      this.continuing = true;
      if (!this.recorded) {
        conversation.record(
          this.turn.text,
          this.data.segments.map((segment) => segment.text).join(""),
          { visual: this.data.visual, audio: this.audioScene || VISUAL_AUDIO[this.data.visual] },
        );
        this.recorded = true;
      }
      state.continueSay = true;
      wx.navigateBack({
        fail: () => {
          this.continuing = false;
          state.continueSay = false;
        },
      });
    },
    finish() {
      leave();
    },
    quiet() {
      conversation.clear();
      state.turn = null;
      wx.redirectTo({ url: "/jido/pages/practice/index" });
    },
  },
});
