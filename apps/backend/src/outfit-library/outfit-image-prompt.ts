import { reviewedOutfitColor, planDateReasons } from "./outfit-library.rules";
import type { OutfitPlan } from "./outfit-library.types";
import type { components } from "@five/api-contract";

export const OUTFIT_PLAN_PROMPT_VERSION = "five-outfit-plan-v1";

export function buildOutfitPlanImagePrompt(input: {
  plan: OutfitPlan;
  fortuneDate: string;
  imageSlot: components["schemas"]["DailyImageSlot"];
  colorBasisElement?: components["schemas"]["ElementCode"];
}): string {
  const plan = input.plan.definition;
  if (planDateReasons(plan, input.fortuneDate, input.imageSlot, input.colorBasisElement).length > 0)
    throw new Error("固定搭配方案不符合任务日期或槽位要求。");
  const roles = { primary: "主色", secondary: "辅助色", accent: "点缀色" } as const;
  const parts = plan.parts.map((part) => {
    const colors = part.colors
      .map(
        (color) =>
          `${reviewedOutfitColor(color.colorCode)?.name ?? color.colorCode}（${roles[color.role]}）`,
      )
      .join("、");
    return `- ${part.itemName}：${colors}；版型${part.silhouette}；材质${part.material}；长短${part.length}；穿法${part.wearingMethod}。`;
  });
  return [
    "写实时尚摄影，单张竖版全身穿搭示范，人物从头到鞋完整入镜，结构自然、便于模仿。",
    `人群：${plan.audience.label}。场景：${plan.scenario.label}。服装厚度：${{ light: "轻薄", medium: "适中", warm: "保暖" }[plan.weight]}。`,
    "以下是固定服装清单，请准确保留每件衣物、颜色位置、版型及穿法：",
    ...parts,
    `穿搭目的：${plan.purpose}。搭配要点：${plan.tip}`,
    "仅按上述清单穿着，不调换上衣和下装颜色，不自行增加其他颜色的服装、鞋包、首饰或纹样。",
    "画面中无日期文字、品牌标志、水印或拼图。背景不替代衣物颜色，肤色和发色不作为衣服配色。",
  ].join("\n");
}
