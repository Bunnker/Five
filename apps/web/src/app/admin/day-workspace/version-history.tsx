"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { adminApi, describeAdminApiError, type ContentVersionList } from "../admin-api";
import { formatAdminDateTime } from "../admin-date-time";
import { versionStateLabels } from "../admin-content-labels";

type HistoryState =
  | { kind: "loading" }
  | { kind: "error"; message: string }
  | { kind: "ready"; data: ContentVersionList };

export function DayVersionHistory({
  fortuneDate,
  onUnauthorized,
}: {
  fortuneDate: string;
  onUnauthorized?: ((status: number) => boolean) | undefined;
}) {
  const [state, setState] = useState<HistoryState>({ kind: "loading" });
  const [refresh, setRefresh] = useState(0);
  useEffect(() => {
    let current = true;
    setState({ kind: "loading" });
    void adminApi.listContentVersions(fortuneDate).then((result) => {
      if (!current) return;
      if (!result.ok) {
        if (!onUnauthorized?.(result.error.status))
          setState({ kind: "error", message: describeAdminApiError(result.error, true) });
      } else if (result.data.fortuneDate !== fortuneDate) {
        setState({ kind: "error", message: "读到的版本不属于当前日期，请重新读取。" });
      } else setState({ kind: "ready", data: result.data });
    });
    return () => {
      current = false;
    };
  }, [fortuneDate, refresh, onUnauthorized]);
  return (
    <section className="admin-editor-section day-version-history" aria-label="日期版本记录">
      <header className="admin-editor-section__header">
        <div>
          <h2>版本记录</h2>
          <p>查看该日期已提交的版本。进入版本详情可核对记录与执行允许的恢复操作。</p>
        </div>
        <button
          className="admin-button admin-button--quiet"
          type="button"
          disabled={state.kind === "loading"}
          onClick={() => setRefresh((value) => value + 1)}
        >
          刷新记录
        </button>
      </header>
      {state.kind === "loading" ? (
        <p role="status">正在读取版本记录…</p>
      ) : state.kind === "error" ? (
        <p role="alert">{state.message}</p>
      ) : state.data.items.length === 0 ? (
        <p>该日期还没有已提交版本，未生效编辑不会显示为历史版本。</p>
      ) : (
        <ol className="admin-version-list" aria-label={`${fortuneDate} 的内容版本`}>
          {state.data.items.map((item) => (
            <li key={item.contentVersion}>
              <span className={`admin-status-badge admin-status-badge--content-${item.state}`}>
                {versionStateLabels[item.state]}
              </span>
              <div>
                <Link
                  href={`/admin/content/versions/${encodeURIComponent(item.contentVersion)}`}
                  target="_blank"
                >
                  {item.contentVersion} · 查看详情
                </Link>
                <small>
                  创建于 {formatAdminDateTime(item.createdAt)} · 状态记录 {item.lifecycleRevision}
                </small>
              </div>
              {state.data.activeContentVersion === item.contentVersion ? (
                <strong>当前在线</strong>
              ) : null}
            </li>
          ))}
        </ol>
      )}
      <p className="admin-inline-note">
        版本详情在新窗口打开，当前日期的未保存输入会留在这里。历史内容不会被原地覆盖。
      </p>
    </section>
  );
}
