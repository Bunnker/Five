import { describe, expect, it } from "vitest";

import { DeterministicDraftGenerator } from "./deterministic-draft.generator";
import { buildDailyOutfitImagePrompt } from "./daily-outfit-image-prompt";

function modules() {
  const generated = new DeterministicDraftGenerator().generate("2026-08-03");
  const names = {
    da_ji: ["红色", "橙色"],
    ci_ji: ["白色", "银色"],
    ping: ["黄色", "棕色"],
  } as const;
  for (const tier of generated.calendar_algorithm!.tiers) {
    if (tier.tierCode === "da_ji" || tier.tierCode === "ci_ji" || tier.tierCode === "ping")
      tier.colors = names[tier.tierCode].map((name, index) => ({
        colorCode: `test-${index}`,
        name,
      }));
  }
  return generated;
}

const cases = [
  { imageSlot: "required_primary", colors: "红色与橙色", scene: "通勤城市街景" },
  { imageSlot: "required_alternative", colors: "红色与白色", scene: "简洁摄影棚" },
  { imageSlot: "optional", colors: "红色与黄色", scene: "简洁摄影棚" },
] as const;

describe("daily outfit image prompt audience", () => {
  it.each(cases)("keeps the legacy $imageSlot prompt unchanged without an audience", (entry) => {
    expect(buildDailyOutfitImagePrompt({ imageSlot: entry.imageSlot, modules: modules() })).toBe(
      `写实时尚摄影，成年东亚模特，全身站姿，${entry.scene}，穿着以${entry.colors}为核心的日常服装，服装结构自然、可模仿，手脚完整，无文字、无品牌标志、无水印，竖版构图。`,
    );
  });

  for (const audience of [
    { code: "adult_men", label: "成年男性", model: "成年中国男性模特", other: "女性" },
    { code: "adult_women", label: "成年女性", model: "成年中国女性模特", other: "男性" },
  ] as const) {
    it.each(cases)(
      `uses ${audience.code} for $imageSlot without inventing age or style`,
      (entry) => {
        const prompt = buildDailyOutfitImagePrompt({
          audience,
          imageSlot: entry.imageSlot,
          modules: modules(),
        });
        expect(prompt).toContain(audience.model);
        expect(prompt).not.toContain(audience.other);
        expect(prompt).not.toMatch(/35|中年|成熟|商务/u);
        expect(prompt).toContain(`${entry.scene}，穿着以${entry.colors}为核心`);
        expect(prompt).toContain("全身站姿");
        expect(prompt).toContain("无文字、无品牌标志、无水印");
      },
    );
  }
});
