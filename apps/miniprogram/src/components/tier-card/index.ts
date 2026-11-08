import type { TierView } from "../../lib/content";
import type { TierGuide } from "../../lib/home-model";

function roleLabel(tierCode: TierView["tierCode"]): string {
  switch (tierCode) {
    case "da_ji":
      return "贵人色";
    case "ci_ji":
      return "合作色";
    case "ping":
      return "奋斗色";
    case "jiao_cha":
      return "消耗色";
    case "bu_li":
      return "避让色";
  }
}

Component({
  options: { styleIsolation: "apply-shared" },
  properties: {
    tier: {
      type: null,
      value: null as TierView | null,
      observer(value: TierView | null) {
        this.setData({ roleLabel: value ? roleLabel(value.tierCode) : "" });
      },
    },
    guide: { type: null, value: null as TierGuide | null },
    expanded: { type: Boolean, value: false },
  },
  data: { roleLabel: "" },
  methods: {
    openOutfits() {
      const tier = this.data.tier;
      if (tier?.actionable) this.triggerEvent("outfits", { tierCode: tier.tierCode });
    },
    toggleGuide() {
      const tier = this.data.tier;
      if (tier) this.triggerEvent("toggle", { tierCode: tier.tierCode });
    },
  },
});
