const { initialize } = require("../../lib/runtime");
const { WRITING_PASSAGES } = require("../../lib/content");
const { backToPractice } = require("../../lib/navigation");
const KEY = "jido.mini.inkworks.v1";
Component({
  data: {
    passages: WRITING_PASSAGES,
    passage: null,
    characters: [],
    index: 0,
    complete: false,
    error: "",
    hasInk: false,
    saved: false,
  },
  methods: {
    onLoad() {
      initialize(wx);
    },
    choose(e) {
      const passage = WRITING_PASSAGES.find((p) => p.id === e.currentTarget.dataset.id);
      if (!passage) return;
      this.works = [];
      this.stroke = [];
      this.pointCount = 0;
      this.setData(
        {
          passage,
          characters: Array.from(passage.text),
          index: 0,
          complete: false,
          error: "",
          hasInk: false,
          saved: false,
        },
        () => this.initCanvas(),
      );
    },
    initCanvas() {
      wx.createSelectorQuery()
        .in(this)
        .select("#ink")
        .fields({ node: true, size: true })
        .exec((res) => {
          if (!res[0] || !res[0].node) {
            this.setData({ error: "画布没有准备好，请返回后重试。" });
            return;
          }
          const { node, width } = res[0];
          const info = wx.getWindowInfo ? wx.getWindowInfo() : wx.getSystemInfoSync();
          this.size = width;
          node.width = width * info.pixelRatio;
          node.height = width * info.pixelRatio;
          this.ctx = node.getContext("2d");
          this.ctx.scale(info.pixelRatio, info.pixelRatio);
          this.clear();
        });
    },
    clear() {
      this.stroke = [];
      this.pointCount = 0;
      this.setData({ hasInk: false });
      if (!this.ctx) return;
      const c = this.ctx,
        s = this.size;
      c.clearRect(0, 0, s, s);
      c.strokeStyle = "rgba(61,70,59,.15)";
      c.lineWidth = 1;
      c.setLineDash([4, 6]);
      c.beginPath();
      c.moveTo(s / 2, 0);
      c.lineTo(s / 2, s);
      c.moveTo(0, s / 2);
      c.lineTo(s, s / 2);
      c.stroke();
      c.setLineDash([]);
    },
    touchStart(e) {
      if (!this.ctx || this.data.complete) return;
      if (this.pointCount >= 1200) {
        this.setData({ error: "这一字的笔迹已足够，可以确认或重写。" });
        return;
      }
      this.currentStroke = [];
      this.point(e.touches[0]);
    },
    touchMove(e) {
      if (this.currentStroke && this.pointCount < 1200) this.point(e.touches[0]);
    },
    touchEnd() {
      if (
        this.currentStroke &&
        this.currentStroke.length > 1 &&
        this.currentStroke.some(
          (p) => Math.hypot(p.x - this.currentStroke[0].x, p.y - this.currentStroke[0].y) > 1,
        )
      ) {
        this.stroke.push(this.currentStroke);
        this.setData({ hasInk: true, error: "" });
      }
      this.currentStroke = null;
    },
    point(touch) {
      if (!touch || !this.ctx) return;
      const point = {
        x: Math.max(0, Math.min(this.size, touch.x)),
        y: Math.max(0, Math.min(this.size, touch.y)),
      };
      const previous = this.currentStroke[this.currentStroke.length - 1];
      this.currentStroke.push(point);
      this.pointCount++;
      if (previous) {
        const c = this.ctx;
        c.strokeStyle = "#3d463b";
        c.lineWidth = 3;
        c.lineCap = "round";
        c.lineJoin = "round";
        c.beginPath();
        c.moveTo(previous.x, previous.y);
        c.lineTo(point.x, point.y);
        c.stroke();
      }
    },
    next() {
      if (!this.data.hasInk) return;
      this.works.push(
        this.stroke.map((s) =>
          s.map((p) => ({ x: (p.x / this.size) * 100, y: (p.y / this.size) * 100 })),
        ),
      );
      const index = this.data.index + 1;
      this.setData(
        { index, complete: index === this.data.characters.length, hasInk: false },
        () => {
          if (!this.data.complete) this.clear();
        },
      );
    },
    save() {
      if (!this.data.complete || this.data.saved) return;
      try {
        const works = wx.getStorageSync(KEY) || [];
        if (!Array.isArray(works)) throw new Error("invalid_storage");
        if (works.length >= 20) {
          this.setData({ error: "本机作品已达 20 份上限，已有作品仍保留，这份暂时无法保存。" });
          return;
        }
        wx.setStorageSync(KEY, [
          {
            text: this.data.passage.text,
            source: this.data.passage.source,
            strokes: this.works,
            createdAt: Date.now(),
          },
          ...works,
        ]);
        this.setData({ saved: true, error: "" });
      } catch {
        this.setData({ error: "作品未能保存，当前笔迹还在，可以稍后重试。" });
      }
    },
    finish() {
      backToPractice();
    },
  },
});
