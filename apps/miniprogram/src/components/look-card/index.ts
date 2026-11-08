import { projectLookDetail } from "../../lib/look-detail";
import type { ContentView, LookView } from "../../lib/content";

Component({
  options: { styleIsolation: "apply-shared" },
  properties: {
    look: { type: Object, value: null },
    formula: { type: Object, value: null },
    expanded: Boolean,
  },
  data: { failed: false, loaded: false, presentation: projectLookDetail(null, null) },
  observers: {
    "look, formula"(look: LookView | null, formula: ContentView["formulas"][number] | null) {
      this.setData({ presentation: projectLookDetail(look, formula) });
    },
    "look.coverImage.assetId, look.imageUrl"() {
      this.setData({ failed: false, loaded: false });
    },
  },
  methods: {
    imageFailed() {
      this.setData({ failed: true, loaded: false });
    },
    imageLoaded() {
      this.setData({ loaded: true });
    },
    retryImage() {
      this.setData({ failed: false, loaded: false });
    },
    openLook(event: WechatMiniprogram.TouchEvent) {
      const lookId: unknown = event.currentTarget.dataset.lookid;
      if (typeof lookId === "string") this.triggerEvent("openlook", { lookId });
    },
  },
});
