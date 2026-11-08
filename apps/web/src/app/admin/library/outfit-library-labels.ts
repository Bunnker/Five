import type { components } from "@five/api-contract";

import { reviewedColorPalette, isReviewedColorCode } from "../../../lib/color-palette";

export const garmentLabels: Record<components["schemas"]["OutfitGarmentCategory"], string> = {
  top: "上衣",
  bottom: "下装",
  dress: "连身衣物",
  outerwear: "外套",
  shoes: "鞋",
  bag: "包",
  accessory: "配饰",
};
export const colorRoleLabels: Record<components["schemas"]["OutfitColorRole"], string> = {
  primary: "主色",
  secondary: "辅助色",
  accent: "点缀色",
};
export const weightLabels: Record<components["schemas"]["OutfitWeight"], string> = {
  light: "轻薄",
  medium: "适中",
  warm: "保暖",
};
export const formulaLabels: Record<components["schemas"]["OutfitFormula"]["kind"], string> = {
  mono: "同色系",
  dual: "双色",
  triple: "三色",
};
export const reasonLabels: Record<components["schemas"]["OutfitEligibilityReason"], string> = {
  template_disabled: "模板尚未启用",
  template_version_changed: "模板版本已更新",
  month_mismatch: "不适合该月份",
  scenario_mismatch: "场景不一致",
  audience_mismatch: "人群不一致",
  weight_mismatch: "服装厚度不一致",
  same_day_duplicate: "与当天另一套方案重复",
  color_mismatch: "配色不符合当天要求",
  garment_mismatch: "单品或穿法不一致",
  classification_pending: "分类待核对",
  review_incomplete: "素材检查未完成",
  rights_incomplete: "权利记录待完善",
  ai_label_incomplete: "AI 标识待完善",
  asset_withdrawn: "素材已停用",
  asset_unavailable: "素材记录暂不可用",
  reuse_disabled: "已暂停复用",
  composition_mismatch: "图片构图不适合此用途",
  recently_used: "近期已经使用",
  future_reserved: "已有日期预留",
  generation_unconfigured: "暂不能按这套方案生图",
  generation_result_unknown: "生成结果待确认",
  no_eligible_plan: "暂无适用方案",
};

export function colorName(code: string): string {
  return isReviewedColorCode(code) ? reviewedColorPalette[code].name : "待选择颜色";
}

export function planColorNames(parts: components["schemas"]["OutfitPlanPart"][]): string {
  return [
    ...new Set(parts.flatMap((part) => part.colors.map((color) => colorName(color.colorCode)))),
  ].join(" / ");
}
