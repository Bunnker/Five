import type { ContentVersionSummary } from "./admin-api";

export const versionStateLabels: Record<ContentVersionSummary["state"], string> = {
  approved: "已保存",
  changes_requested: "需要修改",
  draft: "待补齐",
  in_review: "已保存",
  published: "可查看",
  scheduled: "已保存",
  superseded: "已被新版本替换",
  withdrawn: "已下线",
};
