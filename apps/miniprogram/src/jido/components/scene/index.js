const SCENES = [
  "creek",
  "rain-leaf",
  "ink-mountain",
  "mist-path",
  "forest-dawn",
  "lamp-light",
  "moonlight",
];
Component({
  properties: {
    visual: { type: String, value: "lamp-light" },
    paused: Boolean,
    variant: { type: String, value: "reading" },
  },
  data: {
    path: "/jido/assets/scapes/lamp-light.jpg",
    failed: false,
    wind: false,
    rain: false,
    water: false,
    hidden: false,
  },
  pageLifetimes: {
    hide() {
      this.setData({ hidden: true });
    },
    show() {
      this.setData({ hidden: false });
    },
  },
  observers: {
    visual(value) {
      this.setData({
        path: SCENES.includes(value) ? `/jido/assets/scapes/${value}.jpg` : "",
        failed: false,
        wind: ["mist-path", "ink-mountain", "forest-dawn"].includes(value),
        rain: value === "rain-leaf",
        water: ["creek", "moonlight"].includes(value),
      });
    },
  },
  methods: {
    imageError() {
      this.setData({ failed: true });
    },
  },
});
