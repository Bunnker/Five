"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { isOutfitSchema } from "@five/api-contract/outfit-library";
import { createIdempotencyKey, type AdminSession } from "../admin-api";
import { formatAdminDateTimeWithYear } from "../admin-date-time";
import { useAdminUnauthorizedHandler } from "../use-admin-unauthorized-handler";
import { outfitLibraryApi, describeLibraryError } from "./outfit-library-api";
import {
  initialInspectionReview,
  mergeInspectionInput,
  inspectionCheckLabels,
  type InspectionReview,
  type InspectionHistory,
} from "./image-inspection-form";
import "./image-inspections.css";

const statuses = { pending: "待完成", approved: "检查通过", rejected: "检查不通过" } as const;
const checkStatuses = { pending: "待检查", passed: "通过", failed: "不通过" } as const;
const rightsStatuses = {
  pending: "待确认",
  cleared: "已确认",
  rejected: "不通过",
  revoked: "已撤销",
} as const;
const aiStatuses = {
  not_applicable: "非AI素材，不适用",
  pending: "待完成",
  complete: "已完成",
  failed: "不通过",
} as const;
const rightsKinds: Record<InspectionReview["rightsEvidence"][number]["kind"], string> = {
  license: "授权证明",
  terms_snapshot: "平台条款",
  purchase_receipt: "购买凭据",
  consent: "肖像同意",
  internal_record: "内部记录",
};
type Intent = { review: InspectionReview; key: string; etag: string };

export function ImageInspections({
  assetId,
  session,
  onChanged,
  onState,
}: {
  assetId: string;
  session: AdminSession;
  onChanged: () => void;
  onState: (state: { dirty: boolean; busy: boolean }) => void;
}) {
  const [history, setHistory] = useState<InspectionHistory | null>(null);
  const [review, setReview] = useState<InspectionReview | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [uncertain, setUncertain] = useState(false);
  const [conflict, setConflict] = useState(false);
  const baseline = useRef<InspectionReview | null>(null);
  const current = useRef(review);
  current.current = review;
  const etag = useRef<string | null>(null);
  const alive = useRef(true);
  const active = useRef(false);
  const intent = useRef<Intent | null>(null);
  const requestSequence = useRef(0);
  const unauthorized = useAdminUnauthorizedHandler();
  const dirty = review !== null && JSON.stringify(review) !== JSON.stringify(baseline.current);
  useEffect(() => onState({ dirty, busy }), [dirty, busy, onState]);
  const load = useCallback(
    async (preserve = true) => {
      const ticket = ++requestSequence.current;
      setBusy(true);
      setError(null);
      const result = await outfitLibraryApi.inspections(assetId);
      if (!alive.current || ticket !== requestSequence.current) return;
      setBusy(false);
      if (!result.ok) {
        if (!unauthorized(result.error.status)) setError(describeLibraryError(result.error));
        return;
      }
      if (
        result.data.assetId !== assetId ||
        result.data.source.assetId !== assetId ||
        (result.data.latest !== null && result.data.latest.assetId !== assetId) ||
        result.data.items.some((item) => item.assetId !== assetId)
      ) {
        setError("检查记录不属于当前素材，请重新读取。");
        return;
      }
      const next = initialInspectionReview(result.data);
      const input =
        preserve && current.current && baseline.current
          ? mergeInspectionInput(current.current, baseline.current, next)
          : next;
      baseline.current = next;
      current.current = input;
      setReview(input);
      setHistory(result.data);
      etag.current = result.response.headers.get("ETag");
      setConflict(false);
    },
    [assetId, unauthorized],
  );
  useEffect(() => {
    alive.current = true;
    baseline.current = null;
    current.current = null;
    etag.current = null;
    intent.current = null;
    active.current = false;
    setHistory(null);
    setReview(null);
    setUncertain(false);
    setConflict(false);
    setNotice(null);
    void load(false);
    return () => {
      alive.current = false;
      requestSequence.current++;
    };
  }, [load]);
  function change(patch: Partial<InspectionReview>) {
    setReview((old) => (old ? { ...old, ...patch } : old));
    setError(null);
    setNotice(null);
  }
  async function save() {
    if (active.current || busy || !review || !etag.current || conflict) return;
    let submission = intent.current;
    if (!submission) {
      if (!isOutfitSchema("OutfitImageInspectionRequest", review)) {
        setError("请检查材料引用；权利已确认时至少填写一条实际材料。");
        return;
      }
      try {
        submission = {
          review: structuredClone(review),
          etag: etag.current,
          key: createIdempotencyKey(),
        };
      } catch {
        setError("无法生成操作编号，请刷新后重试。");
        return;
      }
      intent.current = submission;
    }
    const ticket = requestSequence.current;
    active.current = true;
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const result = await outfitLibraryApi.appendInspection(assetId, submission.review, {
        csrfToken: session.csrfToken,
        key: submission.key,
        etag: submission.etag,
      });
      if (!alive.current || ticket !== requestSequence.current) return;
      if (!result.ok) {
        const unknown = ![400, 409, 412, 422, 428].includes(result.error.status);
        setUncertain(unknown);
        setConflict(result.error.status === 412);
        if (!unknown) intent.current = null;
        if (!unauthorized(result.error.status)) setError(describeLibraryError(result.error));
        return;
      }
      if (result.data.assetId !== assetId) {
        setUncertain(true);
        setError("回执不属于当前素材，请重试原保存确认结果。");
        return;
      }
      intent.current = null;
      setUncertain(false);
      const saved = structuredClone(result.data.review);
      baseline.current = saved;
      current.current = saved;
      setReview(saved);
      etag.current = result.response.headers.get("ETag");
      setHistory((old) =>
        old
          ? {
              ...old,
              revision: Math.max(old.revision, result.data.revision),
              latest:
                old.latest && old.latest.revision > result.data.revision ? old.latest : result.data,
              items: [
                result.data,
                ...old.items.filter((item) => item.inspectionId !== result.data.inspectionId),
              ],
            }
          : old,
      );
      setNotice("检查记录已保存。分类和暂停复用设置保持不变；已发布内容不会自动下线。");
      onChanged();
    } finally {
      if (alive.current && ticket === requestSequence.current) {
        active.current = false;
        setBusy(false);
      }
    }
  }
  async function more() {
    if (!history?.nextCursor || busy) return;
    const ticket = requestSequence.current;
    setBusy(true);
    setError(null);
    const result = await outfitLibraryApi.inspections(assetId, { cursor: history.nextCursor });
    if (!alive.current || ticket !== requestSequence.current) return;
    setBusy(false);
    if (!result.ok) {
      if (!unauthorized(result.error.status)) setError(describeLibraryError(result.error));
      return;
    }
    if (
      result.data.assetId !== assetId ||
      result.data.items.some((item) => item.assetId !== assetId)
    ) {
      setError("检查记录不属于当前素材。");
      return;
    }
    setHistory((old) =>
      old
        ? {
            ...old,
            items: [
              ...new Map(
                [...old.items, ...result.data.items].map((item) => [item.inspectionId, item]),
              ).values(),
            ],
            nextCursor: result.data.nextCursor,
          }
        : old,
    );
  }
  return (
    <section className="image-inspections" aria-label="素材检查与历史">
      <header>
        <div>
          <h3>素材检查</h3>
          <p>可以分次保存；分类确认、图片检查和暂停复用分别管理。</p>
        </div>
        <button
          className="admin-button admin-button--quiet"
          type="button"
          disabled={busy || uncertain}
          onClick={() => void load(true)}
        >
          读取最新检查
        </button>
      </header>
      {history && review ? (
        <>
          <p className="image-inspection-status">
            {history.latest
              ? `第 ${history.latest.revision} 次检查 · ${statuses[history.latest.reviewStatus]}`
              : "暂无追加检查记录"}
          </p>
          <details>
            <summary>原素材来源与原始检查</summary>
            <p>{history.source.altText}</p>
            <p>
              来源：
              {history.source.sourceType === "ai_generated"
                ? "AI生成"
                : history.source.sourceType === "fallback_template"
                  ? "降级模板"
                  : "自有或授权素材"}
            </p>
            {history.source.declaredModel ? <p>声明模型：{history.source.declaredModel}</p> : null}
            <p>来源记录：{history.source.sourceMaterialReferences.join("；")}</p>
            <p>
              原始检查：
              {history.source.manualReview
                ? `${formatAdminDateTimeWithYear(history.source.manualReview.reviewedAt)} · ${history.source.manualReview.notes}`
                : "尚无原始检查记录"}
            </p>
          </details>
          <form
            onSubmit={(event) => {
              event.preventDefault();
              void save();
            }}
          >
            <fieldset disabled={busy || uncertain}>
              <div className="image-inspection-grid">
                {(
                  Object.entries(inspectionCheckLabels) as [
                    keyof InspectionReview["checks"],
                    string,
                  ][]
                ).map(([key, label]) => (
                  <label key={key}>
                    <span>{label}</span>
                    <select
                      aria-label={label}
                      value={review.checks[key]}
                      onChange={(event) =>
                        change({ checks: { ...review.checks, [key]: event.currentTarget.value } })
                      }
                    >
                      <option value="pending">待检查</option>
                      <option value="passed">通过</option>
                      <option value="failed">不通过</option>
                    </select>
                  </label>
                ))}
              </div>
              <div className="image-inspection-grid">
                <label>
                  <span>权利材料状态</span>
                  <select
                    value={review.rightsStatus}
                    onChange={(event) =>
                      change({
                        rightsStatus: event.currentTarget.value as InspectionReview["rightsStatus"],
                      })
                    }
                  >
                    <option value="pending">待确认</option>
                    <option value="cleared">已确认</option>
                    <option value="rejected">不通过</option>
                    <option value="revoked">已撤销</option>
                  </select>
                </label>
                <label>
                  <span>AI标识状态</span>
                  <select
                    value={review.aiLabelStatus}
                    onChange={(event) =>
                      change({
                        aiLabelStatus: event.currentTarget
                          .value as InspectionReview["aiLabelStatus"],
                      })
                    }
                  >
                    {history.source.sourceType === "ai_generated" ? (
                      <>
                        <option value="pending">待完成</option>
                        <option value="complete">已完成</option>
                        <option value="failed">不通过</option>
                      </>
                    ) : (
                      <option value="not_applicable">非AI素材，不适用</option>
                    )}
                  </select>
                </label>
              </div>
              <div className="image-inspection-evidence">
                <h4>权利材料引用</h4>
                <p>填写实际授权、条款或记录；上传时的待补编号不能作为确认依据。</p>
                {review.rightsEvidence.map((item, index) => (
                  <div className="image-inspection-evidence-row" key={index}>
                    <label>
                      <span>材料类型 {index + 1}</span>
                      <select
                        value={item.kind}
                        onChange={(event) =>
                          change({
                            rightsEvidence: review.rightsEvidence.map((old, i) =>
                              i === index
                                ? { ...old, kind: event.currentTarget.value as typeof item.kind }
                                : old,
                            ),
                          })
                        }
                      >
                        {Object.entries(rightsKinds).map(([kind, label]) => (
                          <option value={kind} key={kind}>
                            {label}
                          </option>
                        ))}
                      </select>
                    </label>
                    <label>
                      <span>材料引用 {index + 1}</span>
                      <input
                        value={item.reference}
                        maxLength={500}
                        onChange={(event) =>
                          change({
                            rightsEvidence: review.rightsEvidence.map((old, i) =>
                              i === index ? { ...old, reference: event.currentTarget.value } : old,
                            ),
                          })
                        }
                      />
                    </label>
                    <button
                      className="admin-button admin-button--quiet"
                      type="button"
                      onClick={() =>
                        change({
                          rightsEvidence: review.rightsEvidence.filter((_, i) => i !== index),
                        })
                      }
                    >
                      移除材料 {index + 1}
                    </button>
                  </div>
                ))}
                <button
                  type="button"
                  className="admin-button admin-button--quiet"
                  disabled={review.rightsEvidence.length >= 20}
                  onClick={() =>
                    change({
                      rightsEvidence: [
                        ...review.rightsEvidence,
                        { kind: "license", reference: "" },
                      ],
                    })
                  }
                >
                  添加材料引用
                </button>
              </div>
              <label>
                <span>本次检查备注</span>
                <textarea
                  value={review.notes}
                  maxLength={2000}
                  rows={3}
                  onChange={(event) => change({ notes: event.currentTarget.value })}
                />
              </label>
            </fieldset>
            <p>未完成检查暂不满足长期复用；受影响的未提交选用需要重新确认。</p>
            {uncertain ? (
              <p role="status">结果尚未确认，已保留本次输入。重试会使用原操作编号。</p>
            ) : null}
            {conflict ? (
              <p role="status">请先读取最新检查；你的未保存输入会保留，再核对并保存。</p>
            ) : null}
            <button
              className="admin-button admin-button--primary"
              type="submit"
              disabled={busy || conflict || (!dirty && !uncertain)}
            >
              {busy ? "正在处理…" : uncertain ? "重试原检查保存" : "保存本次检查"}
            </button>
          </form>
          <div className="image-inspection-history">
            <h4>历次追加记录</h4>
            {history.items.length === 0 ? (
              <p>尚无追加记录。</p>
            ) : (
              <ol>
                {history.items.map((item) => (
                  <li key={item.inspectionId}>
                    <strong>
                      第 {item.revision} 次 · {statuses[item.reviewStatus]}
                    </strong>
                    <span>{formatAdminDateTimeWithYear(item.recordedAt)}</span>
                    <p>{item.review.notes || "未填写备注"}</p>
                    <details>
                      <summary>查看第 {item.revision} 次检查详情</summary>
                      {(
                        Object.entries(inspectionCheckLabels) as [
                          keyof InspectionReview["checks"],
                          string,
                        ][]
                      ).map(([key, label]) => (
                        <p key={key}>
                          {label}：{checkStatuses[item.review.checks[key]]}
                        </p>
                      ))}
                      <p>
                        权利材料：{rightsStatuses[item.review.rightsStatus]} · AI标识：
                        {aiStatuses[item.review.aiLabelStatus]}
                      </p>
                      {item.rightsRecords.map((record) => (
                        <p key={record.rightsRecordId}>
                          {rightsKinds[record.kind]}：{record.reference}
                        </p>
                      ))}
                      <p>操作者：{item.actorId}</p>
                    </details>
                  </li>
                ))}
              </ol>
            )}
            {history.nextCursor ? (
              <button
                className="admin-button admin-button--quiet"
                type="button"
                disabled={busy}
                onClick={() => void more()}
              >
                更早的检查记录
              </button>
            ) : null}
          </div>
        </>
      ) : busy ? (
        <p role="status">正在读取素材检查…</p>
      ) : null}
      {error ? (
        <p className="outfit-message outfit-message--error" role="alert">
          {error}
        </p>
      ) : null}
      {notice ? (
        <p className="outfit-message" role="status">
          {notice}
        </p>
      ) : null}
    </section>
  );
}
