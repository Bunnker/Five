"use client";

import { useRef, useState, type FormEvent } from "react";
import type { components } from "@five/api-contract";
import { isImageAssetUploadMetadata } from "@five/api-contract/runtime";
import { createIdempotencyKey, type AdminSession } from "../admin-api";
import { shanghaiLocalDateTimeToIso } from "../admin-date-time";
import { useAdminUnauthorizedHandler } from "../use-admin-unauthorized-handler";
import { describeLibraryError, outfitLibraryApi } from "./outfit-library-api";
import { useLibraryLeaveGuard } from "./use-library-leave-guard";
import "./image-upload.css";

type Metadata = components["schemas"]["ImageAssetUploadMetadata"];
type Receipt = components["schemas"]["OutfitImageUploadResult"];
const initialForm = {
  altText: "",
  source: "",
  sourceNote: "",
  rightsReference: "",
  declaredModel: "",
  promptVersion: "",
  generatedAt: "",
  reproductionReference: "",
};
type Intent = { file: File; metadata: Metadata; key: string };

export function LibraryImageUpload({
  session,
  onBack,
  onClassify,
}: {
  session: AdminSession;
  onBack: () => void;
  onClassify: (assetId: string) => Promise<string | null>;
}) {
  const [form, setForm] = useState(initialForm);
  const [file, setFile] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [receipt, setReceipt] = useState<Receipt | null>(null);
  const [uncertain, setUncertain] = useState(false);
  const intent = useRef<Intent | null>(null);
  const active = useRef(false);
  const unauthorized = useAdminUnauthorizedHandler();
  const dirty = receipt === null && (file !== null || Object.values(form).some(Boolean));
  useLibraryLeaveGuard(dirty, busy);
  const disabled = busy || uncertain || receipt !== null;
  function field(name: keyof typeof initialForm, value: string) {
    setForm((old) => ({ ...old, [name]: value }));
    setError(null);
  }
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (active.current || receipt) return;
    let request = intent.current;
    if (!request) {
      if (!file || file.size === 0 || file.size > 8 * 1024 * 1024) {
        setError("请选择一张不超过8MiB的图片。");
        return;
      }
      if (!form.source || !form.sourceNote.trim()) {
        setError("请选择图片来源，并填写来源说明。");
        return;
      }
      let key: string;
      try {
        key = createIdempotencyKey();
      } catch {
        setError("当前浏览器无法生成上传请求标识，请刷新后重试。");
        return;
      }
      const ai = form.source === "ai_generated";
      const metadata = {
        altText: form.altText.trim(),
        sourceType: ai ? "ai_generated" : "licensed",
        generationMethod: ai ? "external_tool" : "licensed_upload",
        declaredModel: ai ? form.declaredModel.trim() || null : null,
        promptVersion: ai ? form.promptVersion.trim() || null : null,
        generatedAt: ai ? shanghaiLocalDateTimeToIso(form.generatedAt) : null,
        reproductionReference: ai ? form.reproductionReference.trim() || null : null,
        sourceMaterialReferences: [form.sourceNote.trim()],
        rightsRecordIds: form.rightsReference.trim()
          ? form.rightsReference
              .split(/\r?\n/u)
              .map((line) => line.trim())
              .filter(Boolean)
          : [`pending-upload-${key}`],
        aiLabelStatus: ai ? "pending" : "not_applicable",
      };
      if (!isImageAssetUploadMetadata(metadata)) {
        setError(
          ai
            ? "请完整填写图片说明、模型、提示词版本、北京时间生成时间和生成记录。"
            : "请检查图片说明和材料引用的格式。",
        );
        return;
      }
      request = { file, metadata, key };
      intent.current = request;
    }
    active.current = true;
    setBusy(true);
    setError(null);
    try {
      const result = await outfitLibraryApi.uploadImage(request.file, request.metadata, {
        key: request.key,
        csrfToken: session.csrfToken,
      });
      if (result.ok) {
        setReceipt(result.data);
        setUncertain(false);
        intent.current = null;
      } else {
        const retrySame = ![400, 409, 413, 415, 422].includes(result.error.status);
        setUncertain(retrySame);
        if (!retrySame) intent.current = null;
        if (!unauthorized(result.error.status)) setError(describeLibraryError(result.error));
      }
    } finally {
      active.current = false;
      setBusy(false);
    }
  }
  async function classify() {
    if (!receipt || active.current) return;
    active.current = true;
    setBusy(true);
    setError(null);
    try {
      setError(await onClassify(receipt.asset.assetId));
    } finally {
      active.current = false;
      setBusy(false);
    }
  }
  return (
    <section className="outfit-library" aria-label="上传图库图片">
      <header className="outfit-library-header">
        <div>
          <p className="admin-kicker">图库入库</p>
          <h1>上传图片</h1>
          <p>先保存素材，再整理分类；不会修改任何日期的展示内容。</p>
        </div>
        <button
          className="admin-button admin-button--quiet"
          disabled={busy}
          type="button"
          onClick={() => {
            if (!dirty || window.confirm("还有未上传的图片或来源信息，确定返回？")) onBack();
          }}
        >
          返回图库
        </button>
      </header>
      {receipt ? (
        <div className="outfit-empty">
          <h2>{receipt.reused ? "已找到图库中的原图片" : "图片已入库"}</h2>
          <p>
            {receipt.reused
              ? "沿用原素材、来源和分类，不覆盖以前的记录。"
              : "图片尚待分类和检查，当前没有安排到任何日期。"}
          </p>
          <p>{receipt.asset.altText}</p>
          <button
            className="admin-button admin-button--primary"
            disabled={busy}
            type="button"
            onClick={() => void classify()}
          >
            继续整理分类
          </button>
        </div>
      ) : (
        <form className="library-image-upload" onSubmit={(event) => void submit(event)}>
          <div className="admin-image-upload__form">
            <label className="admin-image-field admin-image-field--wide">
              <span>选择图片文件</span>
              <input
                type="file"
                accept="image/png,image/jpeg,image/webp,image/avif"
                disabled={disabled}
                onChange={(event) => {
                  setFile(event.currentTarget.files?.[0] ?? null);
                  setError(null);
                }}
              />
            </label>
            <label className="admin-image-field admin-image-field--wide">
              <span>图片说明</span>
              <input
                value={form.altText}
                maxLength={300}
                disabled={disabled}
                onChange={(event) => field("altText", event.currentTarget.value)}
              />
            </label>
            <label className="admin-image-field">
              <span>图片来源</span>
              <select
                value={form.source}
                disabled={disabled}
                onChange={(event) => field("source", event.currentTarget.value)}
              >
                <option value="">请选择来源</option>
                <option value="licensed">自有或已获授权的图片</option>
                <option value="ai_generated">AI生成图片</option>
              </select>
            </label>
            <label className="admin-image-field admin-image-field--wide">
              <span>来源说明</span>
              <textarea
                value={form.sourceNote}
                maxLength={500}
                disabled={disabled}
                rows={3}
                onChange={(event) => field("sourceNote", event.currentTarget.value)}
                placeholder="例如拍摄者、授权出处或生成工具记录"
              />
            </label>
            {form.source === "ai_generated" ? (
              <>
                <label className="admin-image-field">
                  <span>声明模型</span>
                  <input
                    value={form.declaredModel}
                    disabled={disabled}
                    onChange={(event) => field("declaredModel", event.currentTarget.value)}
                  />
                </label>
                <label className="admin-image-field">
                  <span>提示词版本</span>
                  <input
                    value={form.promptVersion}
                    disabled={disabled}
                    onChange={(event) => field("promptVersion", event.currentTarget.value)}
                  />
                </label>
                <label className="admin-image-field">
                  <span>生成时间（北京时间）</span>
                  <input
                    type="datetime-local"
                    value={form.generatedAt}
                    disabled={disabled}
                    onChange={(event) => field("generatedAt", event.currentTarget.value)}
                  />
                </label>
                <label className="admin-image-field">
                  <span>生成记录或重现引用</span>
                  <input
                    value={form.reproductionReference}
                    maxLength={500}
                    disabled={disabled}
                    onChange={(event) => field("reproductionReference", event.currentTarget.value)}
                  />
                </label>
              </>
            ) : null}
            <label className="admin-image-field admin-image-field--wide">
              <span>已有权利材料引用（可稍后补充）</span>
              <textarea
                value={form.rightsReference}
                disabled={disabled}
                rows={2}
                onChange={(event) => field("rightsReference", event.currentTarget.value)}
              />
              <small>未填写时记录为待补材料，上传不代表检查或权利确认通过。</small>
            </label>
          </div>
          {uncertain ? (
            <p role="status">上次结果尚未确认，文件和来源已保留。重试会使用同一个上传请求。</p>
          ) : null}
          <button className="admin-button admin-button--primary" type="submit" disabled={busy}>
            {busy ? "正在上传…" : uncertain ? "重试原上传" : "上传到图库"}
          </button>
        </form>
      )}
      {error ? (
        <p className="outfit-message outfit-message--error" role="alert">
          {error}
        </p>
      ) : null}
    </section>
  );
}
