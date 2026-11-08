import type { components } from "@five/api-contract";

type Summary = components["schemas"]["AdminDaySummary"];
export function displayedColorBasis(summary: Summary, compact = false): string {
  const basis = summary.colorBasis;
  if (compact && basis) return `${basis.elementLabel}${basis.mode === "manual" ? " · 人工" : ""}`;
  return basis
    ? `${basis.elementLabel} · ${basis.mode === "manual" ? "人工配色" : "系统配色"}`
    : `历法${summary.dayElementLabel}`;
}

export function pendingCorrectionText(pending: NonNullable<Summary["pendingCorrection"]>): string {
  const basis = pending.colorBasis;
  const color = basis
    ? ` · ${basis.elementLabel} · ${basis.mode === "manual" ? "人工配色" : "系统配色"}`
    : "";
  const state = { open: "有未生效编辑", applying: "修改正在处理", submitted: "修改待完成生效" }[
    pending.status
  ];
  return `${state}${color}`;
}

export function DayPendingCorrection({
  summary,
  compact = false,
}: {
  summary: Summary;
  compact?: boolean;
}) {
  const pending = summary.pendingCorrection;
  if (compact && pending) {
    const text = pendingCorrectionText(pending);
    const short = { open: "编辑中", applying: "生效中", submitted: "待处理" }[pending.status];
    return (
      <span className="admin-pending-correction" title={text}>
        <span aria-hidden="true">{short}</span>
        <span className="visually-hidden">{text}</span>
      </span>
    );
  }
  return summary.pendingCorrection ? (
    <span className="admin-pending-correction">
      {pendingCorrectionText(summary.pendingCorrection)}
    </span>
  ) : null;
}
