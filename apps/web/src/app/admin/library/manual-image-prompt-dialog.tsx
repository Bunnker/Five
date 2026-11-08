import { useId, useRef, useState } from "react";
import { reviewedColorPalette } from "../../../lib/color-palette";
import { colorName, colorRoleLabels } from "./outfit-library-labels";
import {
  buildManualImagePrompt,
  initialPromptSettings,
  promptBackgrounds,
  promptModelProfiles,
  promptPoses,
  templatePromptRoles,
  type ManualPromptSettings,
  type PromptSource,
} from "./manual-image-prompt";
import "./manual-image-prompt.css";

export function ManualImagePromptButton({ source }: { source: PromptSource }) {
  const id = useId();
  const dialog = useRef<HTMLDialogElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const textArea = useRef<HTMLTextAreaElement>(null);
  const [open, setOpen] = useState(false);
  const [settings, setSettings] = useState(initialPromptSettings);
  const [manual, setManual] = useState(false);
  const [manualText, setManualText] = useState("");
  const [confirmReset, setConfirmReset] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const generated = buildManualImagePrompt(source, settings);
  const text = manual ? manualText : generated.text;
  const latestText = useRef(text);
  latestText.current = text;
  const ready = generated.missingColors.length === 0 && text.trim().length > 0;
  const roles = templatePromptRoles(source);

  function change(patch: Partial<ManualPromptSettings>) {
    setSettings((previous) => ({ ...previous, ...patch }));
    setNotice(null);
  }
  function closed() {
    setOpen(false);
    setConfirmReset(false);
    trigger.current?.focus();
  }
  function editText() {
    setManualText(generated.text);
    setManual(true);
    setNotice(null);
    textArea.current?.focus();
  }
  function restoreStandard() {
    setManual(false);
    setConfirmReset(false);
    setNotice(null);
  }
  async function copy() {
    if (!ready) return;
    try {
      await navigator.clipboard.writeText(text);
      if (latestText.current === text) setNotice("已复制，可粘贴到AI生图窗口。");
    } catch {
      if (latestText.current !== text) return;
      textArea.current?.focus();
      textArea.current?.select();
      setNotice("自动复制未成功，已选中全文；请按 ⌘C / Ctrl+C，或下载文本。");
    }
  }
  function download() {
    if (!ready) return;
    const url = URL.createObjectURL(new Blob([text], { type: "text/plain;charset=utf-8" }));
    const link = document.createElement("a");
    link.href = url;
    link.download = `${Array.from(source.definition.name)
      .map((character) => (character.charCodeAt(0) < 32 ? "-" : character))
      .join("")
      .replace(/[\\/:*?"<>|]/gu, "-")
      .slice(0, 70)}-生图提示词.txt`;
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    setNotice("已请求下载提示词文本，可留作下次使用。");
  }

  return (
    <>
      <button
        ref={trigger}
        className="admin-button admin-button--quiet"
        type="button"
        aria-haspopup="dialog"
        aria-expanded={open}
        onClick={() => {
          setNotice(null);
          dialog.current?.showModal();
          setOpen(true);
        }}
      >
        生图提示词
      </button>
      <dialog
        ref={dialog}
        className="outfit-prompt-dialog"
        aria-labelledby={`${id}-title`}
        aria-describedby={`${id}-description`}
        onClose={closed}
        onKeyDown={(event) => {
          if (event.key !== "Tab") return;
          const controls = Array.from(
            event.currentTarget.querySelectorAll<HTMLElement>(
              "button, a[href], input, select, textarea, summary, [tabindex='0']",
            ),
          ).filter(
            (element) => !element.matches(":disabled") && element.getClientRects().length > 0,
          );
          const first = controls[0];
          const last = controls.at(-1);
          if (event.shiftKey && document.activeElement === first) {
            event.preventDefault();
            last?.focus();
          } else if (!event.shiftKey && document.activeElement === last) {
            event.preventDefault();
            first?.focus();
          }
        }}
      >
        <header className="outfit-prompt-header">
          <div>
            <p>人工生图 · {source.label}</p>
            <h2 id={`${id}-title`}>{source.definition.name} · 生图提示词</h2>
            <p id={`${id}-description`}>选好颜色与拍摄方式，复制到AI生成一张完整穿搭图。</p>
          </div>
          <button
            type="button"
            onClick={() => dialog.current?.close()}
            aria-label="关闭生图提示词窗口"
          >
            关闭
          </button>
        </header>
        <div className="outfit-prompt-body">
          <div className="outfit-prompt-settings">
            <fieldset disabled={manual}>
              <legend>
                {source.kind === "template" ? "1. 选择这次的衣物颜色" : "1. 方案配色已带入"}
              </legend>
              {roles.map((role) => (
                <label className="outfit-prompt-field" key={role}>
                  <span>{colorRoleLabels[role]}</span>
                  <select
                    aria-label={colorRoleLabels[role]}
                    value={settings.colors[role] ?? ""}
                    onChange={(event) =>
                      change({ colors: { ...settings.colors, [role]: event.target.value } })
                    }
                  >
                    <option value="">请选择颜色</option>
                    {Object.entries(reviewedColorPalette).map(([code, color]) => (
                      <option value={code} key={code}>
                        {color.name}
                      </option>
                    ))}
                  </select>
                  <small>
                    {source.kind === "template"
                      ? source.definition.parts
                          .filter((part) => part.colorRole === role)
                          .map((part) => part.itemName)
                          .join("、")
                      : null}
                  </small>
                </label>
              ))}
              {source.kind === "plan" ? (
                <dl className="outfit-prompt-colors">
                  {source.definition.parts.map((part) => (
                    <div key={part.partId}>
                      <dt>{part.itemName}</dt>
                      <dd>
                        {part.colors
                          .map(
                            (color) =>
                              `${colorName(color.colorCode)}（${colorRoleLabels[color.role]}）`,
                          )
                          .join("、")}
                      </dd>
                    </div>
                  ))}
                </dl>
              ) : (
                <p className="outfit-prompt-hint">
                  同色系穿搭可把不同部位选为同一种颜色。用于每日内容时，请按当天配色选择。
                </p>
              )}
              <label className="outfit-prompt-field">
                <span>人物气质</span>
                <select
                  value={settings.beautyProfile}
                  onChange={(event) =>
                    change({
                      beautyProfile: event.target.value as ManualPromptSettings["beautyProfile"],
                    })
                  }
                >
                  {Object.entries(promptModelProfiles).map(([key, item]) => (
                    <option key={key} value={key}>
                      {item.label}
                    </option>
                  ))}
                </select>
              </label>
              <label className="outfit-prompt-field">
                <span>2. 拍摄背景</span>
                <select
                  value={settings.background}
                  onChange={(event) =>
                    change({ background: event.target.value as ManualPromptSettings["background"] })
                  }
                >
                  {Object.entries(promptBackgrounds).map(([key, item]) => (
                    <option key={key} value={key}>
                      {item.label}
                    </option>
                  ))}
                </select>
              </label>
              <label className="outfit-prompt-field">
                <span>人物姿态</span>
                <select
                  value={settings.pose}
                  onChange={(event) =>
                    change({ pose: event.target.value as ManualPromptSettings["pose"] })
                  }
                >
                  {Object.entries(promptPoses).map(([key, item]) => (
                    <option key={key} value={key}>
                      {item.label}
                    </option>
                  ))}
                </select>
              </label>
              <details className="outfit-prompt-more">
                <summary>补充人物和拍摄要求</summary>
                <label className="outfit-prompt-field">
                  <span>人物补充</span>
                  <textarea
                    rows={3}
                    maxLength={500}
                    value={settings.modelNotes}
                    placeholder="例如：齐肩发、自然妆容、希望呈现的年龄段与体态"
                    onChange={(event) => change({ modelNotes: event.target.value })}
                  />
                </label>
                <label className="outfit-prompt-reference">
                  <input
                    type="checkbox"
                    checked={settings.useReference}
                    onChange={(event) => change({ useReference: event.target.checked })}
                  />
                  <span>沿用参考图模特（需同时给AI上传参考图）</span>
                </label>
                <label className="outfit-prompt-field">
                  <span>其他拍摄要求</span>
                  <textarea
                    rows={4}
                    maxLength={2000}
                    value={settings.extra}
                    placeholder="例如：人物靠左留白、调整表情。衣物与颜色仍按上面的清单。"
                    onChange={(event) => change({ extra: event.target.value })}
                  />
                </label>
              </details>
            </fieldset>
            {manual ? (
              <p className="outfit-prompt-hint">正在编辑全文；回到标准稿后可调整左侧设置。</p>
            ) : null}
            <details className="outfit-prompt-more">
              <summary>写法参考与使用提示</summary>
              <p>
                优先写清每件衣物与颜色，再描述人物、构图和光线。复制后在生图工具中选择2:3竖图，生成后逐件检查颜色及完整程度。
              </p>
              <a
                href="https://developers.openai.com/api/docs/guides/image-prompting"
                target="_blank"
                rel="noreferrer"
              >
                OpenAI 官方图像提示词指南
              </a>
              <a
                href="https://prompthero.com/fashion-prompts?sort=newest"
                target="_blank"
                rel="noreferrer"
              >
                PromptHero 时尚提示词案例
              </a>
              <a
                href="https://www.walidriachy.com/lab/fashion-pose-library"
                target="_blank"
                rel="noreferrer"
              >
                全身姿势参考库
              </a>
            </details>
          </div>
          <section className="outfit-prompt-output" aria-label="提示词正文">
            <div className="outfit-prompt-output-heading">
              <label htmlFor={`${id}-text`}>完整生图提示词</label>
              <button
                type="button"
                disabled={!manual && !ready}
                onClick={() =>
                  manual
                    ? manualText === generated.text
                      ? restoreStandard()
                      : setConfirmReset(true)
                    : editText()
                }
              >
                {manual ? "回到标准稿" : "编辑全文"}
              </button>
            </div>
            {confirmReset ? (
              <div className="outfit-prompt-reset" role="alert">
                <p>回到标准稿会舍弃本次全文手改，左侧设置仍保留。</p>
                <button type="button" onClick={restoreStandard}>
                  确认回到标准稿
                </button>
                <button type="button" onClick={() => setConfirmReset(false)}>
                  保留手改
                </button>
              </div>
            ) : null}
            {generated.missingColors.length > 0 ? (
              <p className="outfit-prompt-missing" role="status">
                待补齐：{generated.missingColors.join("、")}。选好后即可复制。
              </p>
            ) : null}
            <textarea
              ref={textArea}
              id={`${id}-text`}
              className="outfit-prompt-text"
              value={text}
              readOnly={!manual}
              spellCheck={false}
              onChange={(event) => {
                setManualText(event.target.value);
                setNotice(null);
              }}
            />
            <p className="outfit-prompt-hint">
              {manual ? "手动编辑稿" : "按搭配字段整理的标准稿"} · {text.length} 字符 ·
              本页保留修改，长期复用请下载保存。
            </p>
          </section>
        </div>
        <footer className="outfit-prompt-footer">
          <p role="status">{notice ?? "复制提示词 → 在AI工具生图 → 回到图库上传"}</p>
          <button type="button" disabled={!ready} onClick={download}>
            下载文本
          </button>
          <button
            className="outfit-prompt-copy"
            type="button"
            disabled={!ready}
            onClick={() => void copy()}
          >
            复制完整提示词
          </button>
        </footer>
      </dialog>
    </>
  );
}
