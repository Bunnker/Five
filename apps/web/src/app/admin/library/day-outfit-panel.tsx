"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { adminApi, createIdempotencyKey, type DailyImageSlot } from "../admin-api";
import type { CorrectionSession } from "../admin-day-image-adapter";
import {
  outfitLibraryApi,
  describeLibraryError,
  type DaySelection,
  type SelectionCandidate,
  type OutfitAudience,
} from "./outfit-library-api";
import { colorName, reasonLabels, weightLabels } from "./outfit-library-labels";
import "./day-outfit-panel.css";

export type OutfitSlotState = {
  status: "untracked" | "ready" | "pending" | "needs_choice" | "failed" | "unavailable";
  use: DaySelection["currentUse"];
  message: string | null;
};
export type OutfitDayStates = Partial<Record<DailyImageSlot, OutfitSlotState>>;
const SLOTS: DailyImageSlot[] = ["required_primary", "required_alternative", "optional"];
const SLOT_LABELS: Record<DailyImageSlot, string> = {
  required_primary: "主方案",
  required_alternative: "备选方案",
  optional: "可选方案",
};

export function outfitSlotState(selection: DaySelection): OutfitSlotState {
  const use = selection.currentUse;
  if (use === null || use.planVersion === null || use.status === "released")
    return { status: "untracked", use, message: null };
  if (use.status === "replacement_required")
    return {
      status: "needs_choice",
      use,
      message: "图片已存入日期草稿，待完成检查后重新确认；也可更换图片。",
    };
  return use.assetId === null
    ? { status: "pending", use, message: "图片正在准备，暂不能让新版本生效。" }
    : { status: "ready", use, message: null };
}

/** Keeps the date's readiness visible after the picker is closed. It only reads
 * server facts; choosing a date or polling never creates a generation task. */
export function DayOutfitMonitor({
  correctionId,
  audience,
  signal,
  paused,
  hasTrackedPlan,
  onState,
  onRefresh,
  onUnauthorized,
}: {
  correctionId: string;
  audience?: OutfitAudience | undefined;
  signal: number;
  paused: boolean;
  hasTrackedPlan: boolean;
  onState: (states: OutfitDayStates) => void;
  onRefresh: (session: CorrectionSession) => void;
  onUnauthorized?: ((status: number) => boolean) | undefined;
}) {
  const callbacks = useRef({ onState, onRefresh });
  useEffect(() => {
    callbacks.current = { onState, onRefresh };
  }, [onState, onRefresh]);
  const known = useRef(false);
  const lastEtag = useRef<string | null>(null);
  useEffect(() => {
    known.current = hasTrackedPlan;
    lastEtag.current = null;
  }, [correctionId, audience?.code, hasTrackedPlan]);
  useEffect(() => {
    if (paused) return;
    let disposed = false,
      reading = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    async function read() {
      if (disposed || reading || document.visibilityState === "hidden") return;
      reading = true;
      try {
        const results = await Promise.all(
          SLOTS.map(async (slot) => ({
            slot,
            result: await outfitLibraryApi.daySelection(correctionId, slot, {
              limit: 1,
              ...(audience === undefined ? {} : { audience: audience.code }),
            }),
          })),
        );
        if (disposed) return;
        const states: OutfitDayStates = {};
        let changed = false;
        for (const { slot, result } of results) {
          if (!result.ok) {
            if (onUnauthorized?.(result.error.status)) return;
            if (known.current)
              states[slot] = {
                status: "unavailable",
                use: null,
                message: "暂时无法确认搭配状态，请刷新后再保存。",
              };
            continue;
          }
          if (result.data.audience?.code !== audience?.code) {
            states[slot] = {
              status: "unavailable",
              use: null,
              message: "穿搭频道不一致，请刷新后再选择。",
            };
            continue;
          }
          states[slot] = outfitSlotState(result.data);
          if (states[slot]!.status !== "untracked") known.current = true;
          if (result.response.headers.get("ETag") !== lastEtag.current) changed = true;
          if (states[slot]!.status === "pending" && audience === undefined) {
            const job = await adminApi.getDayCorrectionImageStatus({
              correctionId,
              imageSlot: slot,
            });
            if (disposed) return;
            if (job.ok && job.data.job?.status === "failed")
              states[slot] = {
                ...states[slot]!,
                status: "failed",
                message: job.data.job.lastError ?? "图片准备失败，请查看结果后再选择。",
              };
          }
        }
        if (disposed) return;
        if (known.current)
          for (const slot of SLOTS)
            states[slot] ??= {
              status: "unavailable",
              use: null,
              message: "暂时无法确认搭配状态，请刷新后再保存。",
            };
        if (changed && known.current) {
          const copy = await adminApi.getDayCorrection(correctionId);
          if (disposed) return;
          const etag = copy.ok ? copy.response.headers.get("ETag") : null;
          if (copy.ok && etag !== null) {
            lastEtag.current = etag;
            callbacks.current.onRefresh({ etag, workingCopy: copy.data });
          } else {
            if (!copy.ok && onUnauthorized?.(copy.error.status)) return;
            for (const slot of SLOTS)
              if (states[slot]?.use?.planVersion != null)
                states[slot] = {
                  ...states[slot]!,
                  status: "unavailable",
                  message: "搭配状态已更新，但最新预览尚未读到，请刷新后再保存。",
                };
          }
        }
        callbacks.current.onState(states);
        if (known.current && !disposed)
          timer = setTimeout(
            () => void read(),
            Object.values(states).some((state) => state.status === "pending") ? 2500 : 30000,
          );
      } catch {
        if (!disposed && known.current) {
          callbacks.current.onState(
            Object.fromEntries(
              SLOTS.map((slot) => [
                slot,
                { status: "unavailable", use: null, message: "搭配状态读取失败，请稍后刷新。" },
              ]),
            ),
          );
          timer = setTimeout(() => void read(), 30000);
        }
      } finally {
        reading = false;
      }
    }
    const wake = () => {
      if (timer !== undefined) clearTimeout(timer);
      void read();
    };
    void read();
    window.addEventListener("focus", wake);
    document.addEventListener("visibilitychange", wake);
    return () => {
      disposed = true;
      if (timer !== undefined) clearTimeout(timer);
      window.removeEventListener("focus", wake);
      document.removeEventListener("visibilitychange", wake);
    };
  }, [correctionId, audience?.code, signal, paused, hasTrackedPlan, onUnauthorized]);
  return null;
}

export function DayOutfitPanel({
  correctionId,
  audience,
  fortuneDate,
  imageSlot,
  csrfToken,
  status,
  disabled = false,
  onBusy,
  onChanged,
  onClose,
  onUnauthorized,
}: {
  correctionId: string;
  audience?: OutfitAudience | undefined;
  fortuneDate: string;
  imageSlot: DailyImageSlot;
  csrfToken: string;
  status?: OutfitSlotState | undefined;
  disabled?: boolean;
  onBusy: (busy: boolean) => void;
  onChanged: (selection: DaySelection) => Promise<void> | void;
  onClose: () => void;
  onUnauthorized?: ((status: number) => boolean) | undefined;
}) {
  const [data, setData] = useState<DaySelection | null>(null);
  const [etag, setEtag] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [needsRefresh, setNeedsRefresh] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [showUnavailable, setShowUnavailable] = useState(false);
  const [allowRecent, setAllowRecent] = useState(false);
  const [acknowledgeFailure, setAcknowledgeFailure] = useState(false);
  const [reason, setReason] = useState("调整当天穿搭方案");
  const [failedImages, setFailedImages] = useState<ReadonlySet<string>>(new Set());
  const heading = useRef<HTMLHeadingElement>(null);
  const sequence = useRef(0);
  const busyRef = useRef(false);
  const alive = useRef(true);
  const intent = useRef<{ bodyKey: string; etag: string; key: string } | null>(null);
  const onChangedRef = useRef(onChanged);
  useEffect(() => {
    onChangedRef.current = onChanged;
  }, [onChanged]);
  async function load(more = false) {
    if (busyRef.current) return;
    const request = ++sequence.current;
    setLoading(true);
    setError(null);
    if (!more) setFailedImages(new Set());
    const result = await outfitLibraryApi.daySelection(correctionId, imageSlot, {
      limit: 20,
      ...(audience === undefined ? {} : { audience: audience.code }),
      ...(more && data?.nextCursor ? { cursor: data.nextCursor } : {}),
    });
    if (!alive.current || request !== sequence.current) return;
    setLoading(false);
    if (!result.ok) {
      if (!onUnauthorized?.(result.error.status)) setError(describeLibraryError(result.error));
      return;
    }
    if (result.data.audience?.code !== audience?.code) {
      setData(null);
      setEtag(null);
      setError("穿搭频道不一致，请刷新后再选择。");
      return;
    }
    setEtag(result.response.headers.get("ETag"));
    setNeedsRefresh(false);
    setData((previous) =>
      more && previous !== null
        ? { ...result.data, candidates: [...previous.candidates, ...result.data.candidates] }
        : result.data,
    );
  }
  useEffect(() => {
    alive.current = true;
    heading.current?.focus();
    void load();
    return () => {
      alive.current = false;
      sequence.current++;
    };
    // The parent keys by correction + audience + slot so late reads or writes
    // cannot update a different channel's picker after switching.
  }, []);
  const useIdentity = status?.use ? `${status.use.useId}:${status.use.revision}` : null;
  const previousUse = useRef(useIdentity);
  useEffect(() => {
    if (useIdentity !== previousUse.current) {
      previousUse.current = useIdentity;
      if (!busyRef.current) void load();
    }
  }, [useIdentity]);
  async function choose(candidate: SelectionCandidate) {
    if (busyRef.current || etag === null || disabled || needsRefresh) return;
    const body = {
      ...(audience === undefined ? {} : { audience: { ...audience } }),
      planVersion: candidate.plan.planVersion,
      assetId: candidate.assetId,
      allowRecentReuse: allowRecent,
      ...(!candidate.hardEligible && candidate.canSavePendingInspection
        ? { savePendingInspection: true }
        : {}),
      reason: reason.trim(),
    };
    if (body.reason.length === 0) {
      setError("请填写选用说明。");
      return;
    }
    const bodyKey = JSON.stringify(body);
    try {
      if (intent.current?.bodyKey !== bodyKey)
        intent.current = { bodyKey, etag, key: createIdempotencyKey() };
    } catch {
      setError("无法创建操作编号，请刷新后重试。");
      return;
    }
    busyRef.current = true;
    setSaving(true);
    onBusy(true);
    sequence.current++;
    setError(null);
    setNotice(null);
    try {
      const result = await outfitLibraryApi.selectDay(correctionId, imageSlot, body, {
        csrfToken,
        key: intent.current.key,
        etag: intent.current.etag,
      });
      if (!alive.current) return;
      if (!result.ok) {
        if (onUnauthorized?.(result.error.status)) return;
        if (result.error.status === 412 || result.error.status === 422) {
          intent.current = null;
          setNeedsRefresh(true);
          setError(
            result.error.status === 412
              ? "这一天的内容已更新。请刷新候选，核对后再选择。"
              : "这套方案或图片的条件已变化，请刷新候选后查看原因。",
          );
        } else setError(describeLibraryError(result.error));
        return;
      }
      intent.current = null;
      if (result.data.use.audience?.code !== audience?.code) {
        setNeedsRefresh(true);
        setError("选用结果的穿搭频道不一致，请刷新核对。");
        return;
      }
      setNotice(
        result.data.use.status === "replacement_required"
          ? "图片已选中。若有失配或停用提示，请重新选择；待补检查不影响保存。"
          : result.data.generationJobId === null
            ? "这套方案已选入。核对预览后，用页面底部按钮保存生效。"
            : "已开始准备图片，完成后会更新预览。也可改选已有图片，再保存修改。",
      );
      const current = await outfitLibraryApi.daySelection(correctionId, imageSlot, {
        limit: 20,
        ...(audience === undefined ? {} : { audience: audience.code }),
      });
      if (!alive.current) return;
      if (current.ok && current.data.audience?.code === audience?.code) {
        setData(current.data);
        setEtag(current.response.headers.get("ETag"));
        await onChangedRef.current(current.data);
      } else {
        if (data !== null) await onChangedRef.current({ ...data, currentUse: result.data.use });
        setError("选择已保存，但最新状态尚未读到。请刷新核对，不要重复生成。");
      }
    } finally {
      busyRef.current = false;
      if (alive.current) setSaving(false);
      onBusy(false);
    }
  }
  const currentUse = status?.use ?? data?.currentUse;
  const currentPlan = data?.candidates.find(
    (candidate) => candidate.plan.planVersion === currentUse?.planVersion,
  )?.plan;
  const pending = status?.status === "pending";
  const failed = status?.status === "failed";
  const visible = (data?.candidates ?? []).filter(
    (candidate) => showUnavailable || candidate.hardEligible || candidate.canSavePendingInspection,
  );
  return (
    <section
      className="day-outfit-panel"
      aria-label={`${SLOT_LABELS[imageSlot]}搭配选择`}
      onKeyDown={(event) => {
        if (event.key === "Escape" && !busyRef.current) {
          event.stopPropagation();
          onClose();
        }
      }}
    >
      <header className="day-outfit-heading">
        <div>
          <p>
            {fortuneDate} · {audience?.label ? `${audience.label} · ` : ""}
            {SLOT_LABELS[imageSlot]}
          </p>
          <h3 ref={heading} tabIndex={-1}>
            选一套完整穿法
          </h3>
          <span>图片、配色和单品说明一起更新；选用后再统一保存生效。</span>
        </div>
        <button
          type="button"
          className="admin-button admin-button--quiet"
          disabled={saving}
          onClick={onClose}
        >
          收起
        </button>
      </header>
      {currentUse?.planVersion ? (
        <div className="day-outfit-current">
          <strong>当前方案{currentPlan ? `：${currentPlan.definition.name}` : "已选定"}</strong>
          <span>
            {status?.message ??
              (currentUse.assetId === null ? "图片尚在准备。" : "图片已选好，等待统一生效。")}
          </span>
        </div>
      ) : null}
      <div className="day-outfit-options">
        <label>
          <input
            type="checkbox"
            checked={showUnavailable}
            disabled={saving}
            onChange={(event) => setShowUnavailable(event.target.checked)}
          />
          显示暂不可选的方案
        </label>
        <button
          type="button"
          className="admin-button admin-button--quiet"
          disabled={saving || loading}
          onClick={() => void load()}
        >
          刷新候选
        </button>
        <Link href="/admin/library">管理搭配与图片</Link>
      </div>
      <div className="day-outfit-choice-options">
        <label className="day-outfit-reason">
          选用说明
          <input
            value={reason}
            maxLength={500}
            disabled={saving}
            onChange={(event) => setReason(event.target.value)}
          />
        </label>
        <label>
          <input
            type="checkbox"
            checked={allowRecent}
            disabled={saving}
            onChange={(event) => setAllowRecent(event.target.checked)}
          />
          本次允许采用近期用过或已有预留的方案
        </label>
        {failed ? (
          <label>
            <input
              type="checkbox"
              checked={acknowledgeFailure}
              disabled={saving}
              onChange={(event) => setAcknowledgeFailure(event.target.checked)}
            />
            我已核对此前生成结果，仍需要重新生成。重新生成可能另行计费。
          </label>
        ) : null}
      </div>
      {error ? (
        <p role="alert" className="day-outfit-error">
          {error}
        </p>
      ) : null}
      {notice ? (
        <p role="status" className="day-outfit-notice">
          {notice}
        </p>
      ) : null}
      {loading && data === null ? <p role="status">正在读取适合这一天的搭配…</p> : null}
      {data !== null && visible.length === 0 ? (
        <div className="day-outfit-empty">
          <strong>暂时没有可选方案</strong>
          <p>可以显示不可选项查看原因，或到搭配库补充这个月份的具体配色方案。</p>
        </div>
      ) : null}
      <div className="day-outfit-grid">
        {visible.map((candidate) => {
          const savedPending =
            currentUse?.planVersion === candidate.plan.planVersion &&
            currentUse.assetId === candidate.assetId &&
            currentUse.status === "replacement_required" &&
            candidate.canSavePendingInspection;
          const selected =
            currentUse?.planVersion === candidate.plan.planVersion &&
            currentUse.assetId === candidate.assetId &&
            currentUse.status !== "replacement_required";
          const soft = candidate.reasons.some(
            (reason) => reason === "recently_used" || reason === "future_reserved",
          );
          const imageKey = `${candidate.plan.planVersion}:${candidate.assetId ?? "generate"}`;
          const canChoose =
            (audience === undefined || candidate.plan.definition.audience.code === audience.code) &&
            (candidate.hardEligible || candidate.canSavePendingInspection === true) &&
            !needsRefresh &&
            (!soft || allowRecent) &&
            !saving &&
            !disabled &&
            !selected &&
            !savedPending &&
            !failedImages.has(imageKey) &&
            (!candidate.requiresGeneration || (!pending && (!failed || acknowledgeFailure)));
          return (
            <article
              key={imageKey}
              className="day-outfit-card"
              data-unavailable={!candidate.hardEligible}
            >
              {candidate.previewUrl !== null && !failedImages.has(imageKey) ? (
                <img
                  src={candidate.previewUrl}
                  alt={`${candidate.plan.definition.name}参考图`}
                  onError={() => setFailedImages((old) => new Set(old).add(imageKey))}
                />
              ) : (
                <div className="day-outfit-image-empty">
                  {candidate.requiresGeneration ? "按方案准备配图" : "图片暂未加载"}
                </div>
              )}
              <div className="day-outfit-card-body">
                <small>
                  {candidate.requiresGeneration
                    ? "需要生成配图"
                    : candidate.imageOrigin === "current_generation"
                      ? "本次生成 · 待检查"
                      : "图库已有图片"}
                </small>
                <h4>{candidate.plan.definition.name}</h4>
                <p>
                  {candidate.plan.definition.scenario.label} ·{" "}
                  {weightLabels[candidate.plan.definition.weight]}
                </p>
                <ul className="day-outfit-parts">
                  {candidate.plan.definition.parts.map((part) => (
                    <li key={part.partId}>
                      <strong>{part.itemName}</strong>
                      <span>
                        {part.colors.map((color) => colorName(color.colorCode)).join(" / ")}
                      </span>
                    </li>
                  ))}
                </ul>
                <p className="day-outfit-tip">{candidate.plan.definition.tip}</p>
                <details>
                  <summary>查看具体穿法</summary>
                  {candidate.plan.definition.parts.map((part) => (
                    <p key={part.partId}>
                      {part.itemName}：{part.silhouette}、{part.material}、{part.length}；
                      {part.wearingMethod}。
                    </p>
                  ))}
                </details>
                {candidate.reasons.length > 0 ? (
                  <ul className="day-outfit-reasons">
                    {candidate.reasons.map((reason) => (
                      <li key={reason}>{reasonLabels[reason]}</li>
                    ))}
                  </ul>
                ) : null}
                <button
                  type="button"
                  className="admin-button admin-button--primary"
                  disabled={!canChoose}
                  onClick={() => void choose(candidate)}
                >
                  {savedPending
                    ? "已存草稿 · 待检查"
                    : !candidate.hardEligible && candidate.canSavePendingInspection
                      ? "存入草稿，稍后检查"
                      : selected
                        ? candidate.assetId === null
                          ? "已选，等待图片"
                          : "当前已选用"
                        : candidate.requiresGeneration
                          ? "按这套生成"
                          : "采用这套图文"}
                </button>
              </div>
            </article>
          );
        })}
      </div>
      {data?.nextCursor ? (
        <button
          type="button"
          className="admin-button admin-button--quiet"
          disabled={loading || saving}
          onClick={() => void load(true)}
        >
          {loading ? "正在加载…" : "加载更多方案"}
        </button>
      ) : null}
    </section>
  );
}
