"use client";

import { useState, type ReactNode } from "react";
import type { AdminDayDetail } from "../admin-api";

const sourceLabels: Record<
  AdminDayDetail["previewSource"],
  { title: string; description: string }
> = {
  published: { title: "当前展示", description: "用户当前看到的内容，点击保存修改后更新。" },
  scheduled: { title: "已保存", description: "已经安排上线的内容，尚未到公开生效时间。" },
  approved: { title: "已保存", description: "已核对但尚未发布的内容，不是当前用户展示。" },
  draft: { title: "待补齐内容", description: "尚未补齐的编辑内容，补齐后保存即可查看。" },
  none: { title: "当前展示", description: "该日期暂无可读取的展示内容，仅显示已知日期摘要。" },
};

/** Keeps the display snapshot separate from editing, without copying either into local state. */
export function PreviewComparison({
  display,
  editing,
  displaySource,
  editingLabel,
  displayAudienceLabel,
  displayDescription,
}: {
  display: ReactNode;
  editing: ReactNode | null;
  displaySource: AdminDayDetail["previewSource"];
  editingLabel: string;
  displayAudienceLabel?: string | undefined;
  displayDescription?: string | undefined;
}) {
  const [source, setSource] = useState<"display" | "editing">("editing");
  const effectiveSource = editing === null ? "display" : source;
  return (
    <div className="day-preview-comparison">
      <div className="day-preview-source" role="group" aria-label="预览内容来源">
        <button
          type="button"
          aria-pressed={effectiveSource === "display"}
          onClick={() => setSource("display")}
        >
          {sourceLabels[displaySource].title}
          {displayAudienceLabel ? ` · ${displayAudienceLabel}` : ""}
        </button>
        <button
          type="button"
          disabled={editing === null}
          aria-pressed={effectiveSource === "editing"}
          onClick={() => setSource("editing")}
        >
          本次修改
        </button>
      </div>
      <p className="day-preview-source-note" role="status">
        {effectiveSource === "display"
          ? (displayDescription ?? sourceLabels[displaySource].description)
          : editingLabel}
      </p>
      <div className="admin-phone-preview">{effectiveSource === "display" ? display : editing}</div>
    </div>
  );
}
