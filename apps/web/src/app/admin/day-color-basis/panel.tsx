"use client";

import { useEffect, useRef, useState } from "react";
import type { components } from "@five/api-contract";
import { COLOR_BASIS_LABELS } from "@five/api-contract/color-basis";
import {
  createIdempotencyKey,
  describeAdminApiError,
  type DayCorrectionWorkingCopy,
} from "../admin-api";
import type { CorrectionSession } from "../admin-day-image-adapter";
import { dayColorBasisApi, type ColorBasisChangeResult, type ColorBasisCommand } from "./api";
import "./panel.css";

type Element = components["schemas"]["ElementCode"];
type Tier = {
  tierCode: components["schemas"]["TierCode"];
  algorithmLabel: string;
  elementLabel: string;
  colors: readonly { name: string }[];
};
type Props = {
  fortuneDate: string;
  shichen: string;
  originalElement: Element;
  publicBasis?: components["schemas"]["PublicColorBasis"];
  fallbackTiers: readonly Tier[];
  workingCopy: DayCorrectionWorkingCopy | null;
  csrfToken: string;
  disabled: boolean;
  hasUnsavedCopy: boolean;
  ensureWorkingCopy: () => Promise<CorrectionSession | null>;
  onSession: (session: CorrectionSession) => void;
  onSaved: (result: ColorBasisChangeResult) => void;
  onBusy: (busy: boolean) => void;
  onUnauthorized?: (status: number) => boolean;
};

export function DayColorBasisPanel(props: Props) {
  const [session, setSession] = useState<CorrectionSession | null>(null);
  const [choice, setChoice] = useState<Element | "automatic">("automatic");
  const [reason, setReason] = useState("");
  const [editing, setEditing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [conflict, setConflict] = useState(false);
  const [receipt, setReceipt] = useState<ColorBasisChangeResult | null>(null);
  const attempt = useRef<{ signature: string; key: string } | null>(null);
  const active = useRef(false);
  const alive = useRef(true);
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);
  const calendar = props.workingCopy?.modules.calendar_algorithm;
  const basis = calendar?.colorBasis ?? props.publicBasis;
  const originalElement = calendar?.calendar.dayElement ?? props.originalElement;
  const tiers = calendar?.tiers ?? props.fallbackTiers;

  async function run(work: () => Promise<void>) {
    if (active.current) return;
    active.current = true;
    setBusy(true);
    props.onBusy(true);
    setMessage(null);
    try {
      await work();
    } finally {
      active.current = false;
      if (alive.current) {
        setBusy(false);
        props.onBusy(false);
      }
    }
  }
  async function readLatest(correctionId: string) {
    const result = await dayColorBasisApi.read(correctionId);
    if (!alive.current) return null;
    if (!result.ok) {
      if (!props.onUnauthorized?.(result.error.status))
        setMessage(describeAdminApiError(result.error, true));
      return null;
    }
    if (
      result.data.workingCopy.fortuneDate !== props.fortuneDate ||
      result.data.workingCopy.status !== "open"
    ) {
      setMessage("这次编辑已结束，请刷新当天内容后再开始修改。");
      return null;
    }
    setSession(result.data);
    props.onSession(result.data);
    return result.data;
  }
  async function open() {
    if (props.disabled || props.hasUnsavedCopy) return;
    await run(async () => {
      const existing = await props.ensureWorkingCopy();
      if (!existing || !alive.current) return;
      const latest = await readLatest(existing.workingCopy.correctionId);
      if (!latest) return;
      if (
        !latest.workingCopy.modules.calendar_algorithm ||
        !latest.workingCopy.modules.copy_and_formula
      ) {
        setMessage("当天内容尚在准备，待日历和文字就绪后再调整配色依据。");
        return;
      }
      const current = latest.workingCopy.modules.calendar_algorithm?.colorBasis;
      setChoice(current?.mode === "manual" ? current.element : "automatic");
      setReason("");
      setConflict(false);
      setReceipt(null);
      attempt.current = null;
      setEditing(true);
    });
  }
  async function save() {
    if (
      session === null ||
      (receipt === null && (props.disabled || props.hasUnsavedCopy || !reason.trim() || conflict))
    )
      return;
    await run(async () => {
      let accepted = receipt;
      if (accepted === null) {
        const command: ColorBasisCommand =
          choice === "automatic"
            ? { mode: "automatic", reason: reason.trim() }
            : { mode: "manual", element: choice, reason: reason.trim() };
        const signature = JSON.stringify([session.workingCopy.correctionId, session.etag, command]);
        if (attempt.current?.signature !== signature)
          attempt.current = { signature, key: createIdempotencyKey() };
        const result = await dayColorBasisApi.save(
          session,
          command,
          props.csrfToken,
          attempt.current.key,
        );
        if (!alive.current) return;
        if (!result.ok) {
          if (!props.onUnauthorized?.(result.error.status)) {
            setMessage(describeAdminApiError(result.error, true));
            setConflict(result.error.status === 412);
          }
          return;
        }
        accepted = result.data;
        setReceipt(accepted);
      }
      const latest = await readLatest(session.workingCopy.correctionId);
      if (!alive.current) return;
      if (!latest || latest.workingCopy.draftRevision < accepted.draftRevision) {
        setMessage("配色依据已保存，暂未读到最新结果。请重新读取，不必再次提交。");
        return;
      }
      props.onSaved(accepted);
      setEditing(false);
      setReceipt(null);
      attempt.current = null;
      setMessage(
        latest.workingCopy.preview?.content
          ? "配色依据已保存，请核对完整预览和穿搭状态。"
          : "配色依据已保存，请先补齐穿搭图片，再核对完整预览。",
      );
    });
  }
  return (
    <section
      className="admin-editor-section admin-algorithm-readonly admin-color-basis-panel"
      aria-label="本日配色依据"
    >
      <header className="admin-editor-section__header">
        <div>
          <p className="admin-kicker">01 · 本日配色</p>
          <h2>本日配色依据</h2>
          <p>保留原始历法，按本日配色依据统一推导完整五档。</p>
        </div>
      </header>
      <dl className="admin-algorithm-facts">
        <div>
          <dt>内容日期</dt>
          <dd>{props.fortuneDate}</dd>
        </div>
        <div>
          <dt>预览时辰</dt>
          <dd>{props.shichen}时</dd>
        </div>
        <div>
          <dt>原始历法五行</dt>
          <dd>{COLOR_BASIS_LABELS[originalElement]}</dd>
        </div>
        <div>
          <dt>当前配色依据</dt>
          <dd>
            {COLOR_BASIS_LABELS[basis?.element ?? originalElement]} ·{" "}
            {basis?.mode === "manual" ? "人工指定" : "系统自动"}
          </dd>
        </div>
      </dl>
      {tiers.length ? (
        <ol className="admin-algorithm-tiers" aria-label="五档顺序与颜色">
          {tiers.map((tier, index) => (
            <li key={tier.tierCode}>
              <span>{String(index + 1).padStart(2, "0")}</span>
              <strong>{tier.algorithmLabel}</strong>
              <small>{tier.elementLabel}</small>
              <em>{tier.colors.map((color) => color.name).join("、")}</em>
            </li>
          ))}
        </ol>
      ) : null}
      {calendar?.colorBasis ? (
        <p className="admin-readonly-selection">最近调整原因：{calendar.colorBasis.reason}</p>
      ) : null}
      {editing ? (
        <div className="admin-color-basis-form">
          <label>
            本日配色依据
            <select
              value={choice}
              disabled={busy || receipt !== null}
              onChange={(event) => {
                const value = event.target.value;
                if (
                  value === "automatic" ||
                  Object.prototype.hasOwnProperty.call(COLOR_BASIS_LABELS, value)
                )
                  setChoice(value as Element | "automatic");
              }}
            >
              <option value="automatic">系统自动（{COLOR_BASIS_LABELS[originalElement]}）</option>
              {Object.entries(COLOR_BASIS_LABELS).map(([element, label]) => (
                <option key={element} value={element}>
                  人工指定 · {label}
                </option>
              ))}
            </select>
          </label>
          <label>
            修改原因
            <textarea
              value={reason}
              maxLength={500}
              disabled={busy || receipt !== null}
              onChange={(event) => setReason(event.target.value)}
              placeholder="说明本日调整或恢复自动的原因"
            />
          </label>
          <p>
            有效五行变化时，系统会更新配色说明和分享文字，并检查当前搭配及图片；实际衣物不会自动改色。
          </p>
          <div className="admin-color-basis-actions">
            {conflict ? (
              <button
                type="button"
                className="admin-button admin-button--quiet"
                disabled={busy}
                onClick={() =>
                  void run(async () => {
                    if (session && (await readLatest(session.workingCopy.correctionId))) {
                      setConflict(false);
                      attempt.current = null;
                      setMessage("已读取最新内容，选项与修改原因已保留，请核对后再保存。");
                    }
                  })
                }
              >
                读取最新内容
              </button>
            ) : (
              <button
                type="button"
                className="admin-button admin-button--primary"
                disabled={
                  busy ||
                  (receipt === null && (props.disabled || props.hasUnsavedCopy || !reason.trim()))
                }
                onClick={() => void save()}
              >
                {busy ? "正在保存…" : receipt ? "读取已保存结果" : "保存配色依据"}
              </button>
            )}
            <button
              type="button"
              className="admin-button admin-button--quiet"
              disabled={busy}
              onClick={() => setEditing(false)}
            >
              取消编辑
            </button>
          </div>
        </div>
      ) : (
        <button
          type="button"
          className="admin-button admin-button--quiet"
          disabled={busy || props.disabled || props.hasUnsavedCopy}
          onClick={() => void open()}
        >
          调整本日配色
        </button>
      )}
      {props.hasUnsavedCopy ? (
        <p className="admin-readonly-selection">请先保存或撤销未保存的文案，再调整配色依据。</p>
      ) : null}
      <p className="admin-readonly-selection">
        日期与时辰保持系统计算；五档颜色不能分别手填，可通过本日配色依据统一调整。
      </p>
      {message ? (
        <p role="status" className="admin-readonly-selection">
          {message}
        </p>
      ) : null}
    </section>
  );
}
