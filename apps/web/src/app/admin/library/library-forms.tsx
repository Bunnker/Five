"use client";

import { isOutfitSchema } from "@five/api-contract/outfit-library";
import { useRef, useState, type FormEvent, type ReactNode } from "react";

import { isReviewedColorCode, reviewedColorPalette } from "../../../lib/color-palette";
import type { AdminApiResult, AdminSession } from "../admin-api";
import { useAdminUnauthorizedHandler } from "../use-admin-unauthorized-handler";
import { ImageInspections } from "./image-inspections";
import { useLibraryLeaveGuard } from "./use-library-leave-guard";
import {
  colorName,
  colorRoleLabels,
  formulaLabels,
  garmentLabels,
  planColorNames,
  reasonLabels,
  weightLabels,
} from "./outfit-library-labels";
import {
  describeLibraryError,
  outfitLibraryApi,
  type ImageDefinition,
  type ImageProfile,
  type Plan,
  type PlanDefinition,
  type PlanPart,
  type Template,
  type TemplateDefinition,
  type TemplatePart,
  type WriteOptions,
} from "./outfit-library-api";

const layerLabels: Record<TemplatePart["layer"], string> = {
  base: "内搭",
  outer: "外层",
  standalone: "主体衣物",
  accessory: "鞋包配饰",
};
const themeChoices = {
  commute: "日常通勤",
  relaxed_waist: "腰腹留量",
  summer_outing: "夏日出行",
  easy_daily: "轻松日常",
  texture: "纹理搭配",
  soft_commute: "柔和通勤",
  layering: "层次搭配",
  proportion: "上下比例",
  comfort: "舒适活动",
  winter_daily: "冬季日常",
  winter_commute: "冬季通勤",
  onepiece: "连身搭配",
  outing: "出行搭配",
};

const audienceChoices = [
  { code: "adult_women", label: "成年女性" },
  { code: "adult_men", label: "成年男性" },
  { code: "all", label: "通用" },
] as const;

function identifier(prefix: string): string {
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  return `${prefix}-${Array.from(bytes, (value) => value.toString(16).padStart(2, "0")).join("")}`;
}

function newPart(
  category: TemplatePart["category"],
  role: TemplatePart["colorRole"],
): TemplatePart {
  return {
    partId: identifier("part"),
    category,
    colorRole: role,
    itemName: garmentLabels[category],
    silhouette: "日常合体留量",
    material: "常见织物",
    length: "常规长度",
    wearingMethod: "自然穿着",
    layer: ["shoes", "bag", "accessory"].includes(category)
      ? "accessory"
      : category === "top"
        ? "base"
        : "standalone",
  };
}

function blankTemplate(): TemplateDefinition {
  return {
    name: "",
    familyId: identifier("family"),
    scenario: { code: "daily", label: "日常" },
    audience: { code: "adult_women", label: "成年女性" },
    themeCodes: ["easy_daily"],
    applicableMonths: [3, 4, 5, 9, 10, 11],
    weight: "medium",
    formulaKinds: ["mono", "dual", "triple"],
    purpose: "方便照着穿的日常搭配",
    tip: "单品保持舒适的活动空间。",
    alternatives: [],
    parts: [newPart("top", "primary"), newPart("bottom", "secondary"), newPart("shoes", "accent")],
  };
}

export function useLibraryMutation(session: AdminSession) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const active = useRef(false);
  const pending = useRef<{ signature: string; key: string } | null>(null);
  const unauthorized = useAdminUnauthorizedHandler();
  async function run<T>(
    signature: unknown,
    work: (options: WriteOptions) => Promise<AdminApiResult<T>>,
    etag?: string,
  ): Promise<Extract<AdminApiResult<T>, { ok: true }> | null> {
    if (active.current) return null;
    active.current = true;
    setBusy(true);
    setError(null);
    const signatureText = JSON.stringify([signature, etag]);
    try {
      if (pending.current?.signature !== signatureText)
        pending.current = { signature: signatureText, key: identifier("library") };
      const result = await work({
        csrfToken: session.csrfToken,
        key: pending.current.key,
        ...(etag ? { etag } : {}),
      });
      if (!result.ok) {
        if (!unauthorized(result.error.status)) setError(describeLibraryError(result.error));
        return null;
      }
      pending.current = null;
      return result;
    } catch {
      setError("操作未完成，请保留当前编辑并重试。");
      return null;
    } finally {
      active.current = false;
      setBusy(false);
    }
  }
  return { busy, error, run, clearError: () => setError(null) };
}

function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <label className="outfit-field">
      <span>{label}</span>
      {children}
    </label>
  );
}

function Months({ value, onChange }: { value: number[]; onChange: (months: number[]) => void }) {
  return (
    <fieldset className="outfit-months">
      <legend>适用月份</legend>
      <div>
        {Array.from({ length: 12 }, (_, index) => index + 1).map((month) => (
          <label key={month}>
            <input
              type="checkbox"
              checked={value.includes(month)}
              onChange={() =>
                onChange(
                  value.includes(month)
                    ? value.filter((item) => item !== month)
                    : [...value, month].sort((a, b) => a - b),
                )
              }
            />
            <span>{month}月</span>
          </label>
        ))}
      </div>
    </fieldset>
  );
}

type PartBase = Omit<TemplatePart, "colorRole">;
function PartFields({
  value,
  onChange,
}: {
  value: PartBase;
  onChange: (patch: Partial<PartBase>) => void;
}) {
  return (
    <div className="outfit-part-fields">
      <Field label="单品名称">
        <input
          required
          maxLength={60}
          value={value.itemName}
          onChange={(event) => onChange({ itemName: event.target.value })}
        />
      </Field>
      <Field label="品类">
        <select
          value={value.category}
          onChange={(event) => {
            const category = event.target.value;
            if (isOutfitSchema("OutfitGarmentCategory", category))
              onChange({
                category,
                ...(["shoes", "bag", "accessory"].includes(category)
                  ? { layer: "accessory" as const }
                  : {}),
              });
          }}
        >
          {Object.entries(garmentLabels).map(([code, label]) => (
            <option key={code} value={code}>
              {label}
            </option>
          ))}
        </select>
      </Field>
      <Field label="穿着层次">
        <select
          value={value.layer}
          onChange={(event) => {
            const layer = event.target.value;
            if (
              layer === "base" ||
              layer === "outer" ||
              layer === "standalone" ||
              layer === "accessory"
            )
              onChange({ layer });
          }}
        >
          {Object.entries(layerLabels).map(([code, label]) => (
            <option key={code} value={code}>
              {label}
            </option>
          ))}
        </select>
      </Field>
      <Field label="版型">
        <input
          required
          maxLength={120}
          value={value.silhouette}
          onChange={(event) => onChange({ silhouette: event.target.value })}
        />
      </Field>
      <Field label="材质">
        <input
          required
          maxLength={120}
          value={value.material}
          onChange={(event) => onChange({ material: event.target.value })}
        />
      </Field>
      <Field label="长短">
        <input
          required
          maxLength={80}
          value={value.length}
          onChange={(event) => onChange({ length: event.target.value })}
        />
      </Field>
      <Field label="具体穿法">
        <input
          required
          maxLength={200}
          value={value.wearingMethod}
          onChange={(event) => onChange({ wearingMethod: event.target.value })}
        />
      </Field>
    </div>
  );
}

function ColorSelect({
  value,
  onChange,
  label,
}: {
  value: string;
  onChange: (color: string) => void;
  label: string;
}) {
  return (
    <Field label={label}>
      <select
        value={value}
        onChange={(event) => {
          if (isReviewedColorCode(event.target.value)) onChange(event.target.value);
        }}
      >
        {Object.entries(reviewedColorPalette).map(([code, color]) => (
          <option value={code} key={code}>
            {color.name}
          </option>
        ))}
      </select>
    </Field>
  );
}

export function ColorChips({ parts }: { parts: PlanPart[] }) {
  return (
    <div className="outfit-color-chips">
      {[...new Set(parts.flatMap((part) => part.colors.map((color) => color.colorCode)))].map(
        (code) => (
          <span key={code}>
            <i
              style={{
                background: isReviewedColorCode(code)
                  ? reviewedColorPalette[code].value
                  : "transparent",
              }}
            />
            {colorName(code)}
          </span>
        ),
      )}
    </div>
  );
}

function ColorFields({ part, onChange }: { part: PlanPart; onChange: (part: PlanPart) => void }) {
  return (
    <div className="outfit-part-colors">
      {part.colors.map((color, index) => (
        <div className="outfit-color-editor" key={index}>
          <ColorSelect
            label={index === 0 ? "主要颜色" : "纹样或补充色"}
            value={color.colorCode}
            onChange={(code) =>
              onChange({
                ...part,
                colors: part.colors.map((old, i) =>
                  i === index ? { ...old, colorCode: code } : old,
                ),
              })
            }
          />
          <Field label="颜色作用">
            <select
              value={color.role}
              onChange={(event) => {
                const role = event.target.value;
                if (isOutfitSchema("OutfitColorRole", role))
                  onChange({
                    ...part,
                    colors: part.colors.map((old, i) => (i === index ? { ...old, role } : old)),
                  });
              }}
            >
              {Object.entries(colorRoleLabels).map(([code, label]) => (
                <option value={code} key={code}>
                  {label}
                </option>
              ))}
            </select>
          </Field>
          {part.colors.length > 1 ? (
            <button
              type="button"
              className="admin-button admin-button--quiet"
              onClick={() =>
                onChange({ ...part, colors: part.colors.filter((_, i) => i !== index) })
              }
            >
              移除颜色
            </button>
          ) : null}
        </div>
      ))}
      {part.colors.length < 4 ? (
        <button
          type="button"
          className="outfit-text-action"
          onClick={() =>
            onChange({
              ...part,
              colors: [...part.colors, { colorCode: "white", role: "secondary" }],
            })
          }
        >
          ＋ 添加纹样颜色
        </button>
      ) : null}
    </div>
  );
}

function Messages({ error, notice }: { error: string | null; notice?: string | null }) {
  return (
    <>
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
    </>
  );
}

export function TemplateEditor({
  initial,
  initialEtag,
  copy,
  session,
  onBack,
  onChanged,
}: {
  initial?: Template;
  initialEtag?: string;
  copy?: boolean;
  session: AdminSession;
  onBack: () => void;
  onChanged: () => void;
}) {
  const [record, setRecord] = useState(copy ? undefined : initial);
  const [etag, setEtag] = useState(copy ? undefined : initialEtag);
  const [definition, setDefinition] = useState<TemplateDefinition>(() =>
    initial
      ? {
          ...structuredClone(initial.workingDefinition),
          ...(copy ? { name: `${initial.workingDefinition.name} · 新方案` } : {}),
        }
      : blankTemplate(),
  );
  const [reason, setReason] = useState("整理搭配模板");
  const [notice, setNotice] = useState<string | null>(null);
  const mutation = useLibraryMutation(session);
  const initialDefinition = useRef(JSON.stringify(definition));
  const dirty =
    record === undefined || JSON.stringify(record.workingDefinition) !== JSON.stringify(definition);
  const hasUnsavedDefinition = record
    ? dirty
    : initialDefinition.current !== JSON.stringify(definition);
  useLibraryLeaveGuard(hasUnsavedDefinition, mutation.busy);
  const change = (patch: Partial<TemplateDefinition>) => {
    setDefinition((value) => ({ ...value, ...patch }));
    setNotice(null);
  };
  const partChange = (index: number, patch: Partial<TemplatePart>) =>
    change({
      parts: definition.parts.map((part, i) => (i === index ? { ...part, ...patch } : part)),
    });

  async function save(enable: boolean) {
    let current = record;
    let currentEtag = etag;
    if (dirty) {
      const result = await mutation.run(
        ["save-template", current?.templateId, definition, reason],
        (options) =>
          current
            ? outfitLibraryApi.saveTemplate(current.templateId, definition, reason, options)
            : outfitLibraryApi.createTemplate(definition, reason, options),
        currentEtag,
      );
      if (result === null) return;
      current = result.data;
      currentEtag = result.response.headers.get("ETag") ?? undefined;
      initialDefinition.current = JSON.stringify(current.workingDefinition);
      setRecord(current);
      setEtag(currentEtag);
      setDefinition(structuredClone(current.workingDefinition));
      onChanged();
    }
    if (enable && current && currentEtag) {
      const target = current;
      const result = await mutation.run(
        ["freeze-template", target.templateId, reason],
        (options) => outfitLibraryApi.freezeTemplate(target.templateId, true, reason, options),
        currentEtag,
      );
      if (result === null) return;
      setRecord(result.data);
      setEtag(result.response.headers.get("ETag") ?? undefined);
      onChanged();
      setNotice("已保存并启用，后续选用会采用这次编辑。");
    } else setNotice("编辑已保存，启用后才会影响后续选用。");
  }

  return (
    <section className="outfit-editor">
      <button
        className="outfit-text-action"
        type="button"
        disabled={mutation.busy}
        onClick={() => {
          if (!hasUnsavedDefinition || window.confirm("还有未保存的编辑，确定离开？")) onBack();
        }}
      >
        ← 返回搭配库
      </button>
      <header>
        <p className="admin-kicker">OUTFIT TEMPLATE</p>
        <h2>{record ? "编辑搭配模板" : "新建搭配模板"}</h2>
        <p>先确定单品与穿法，具体颜色在配色方案中选择。</p>
      </header>
      <form
        className="outfit-form"
        onSubmit={(event: FormEvent) => {
          event.preventDefault();
          void save(false);
        }}
      >
        <fieldset disabled={mutation.busy}>
          <div className="outfit-form-grid">
            <Field label="模板名称">
              <input
                required
                maxLength={80}
                value={definition.name}
                onChange={(event) => change({ name: event.target.value })}
              />
            </Field>
            <Field label="使用场景">
              <select
                value={definition.scenario.code}
                onChange={(event) =>
                  change({
                    scenario:
                      event.target.value === "commute"
                        ? { code: "commute", label: "通勤" }
                        : { code: "daily", label: "日常" },
                  })
                }
              >
                {!["daily", "commute"].includes(definition.scenario.code) ? (
                  <option value={definition.scenario.code}>{definition.scenario.label}</option>
                ) : null}
                <option value="daily">日常</option>
                <option value="commute">通勤</option>
              </select>
            </Field>
            <Field label="适用人群">
              <select
                value={definition.audience.code}
                onChange={(event) => {
                  const audience = audienceChoices.find(({ code }) => code === event.target.value);
                  if (audience) change({ audience: { ...audience } });
                }}
              >
                {audienceChoices.map((audience) => (
                  <option value={audience.code} key={audience.code}>
                    {audience.label}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="穿着厚度">
              <select
                value={definition.weight}
                onChange={(event) => {
                  const weight = event.target.value;
                  if (isOutfitSchema("OutfitWeight", weight)) change({ weight });
                }}
              >
                {Object.entries(weightLabels).map(([code, label]) => (
                  <option key={code} value={code}>
                    {label}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="穿搭主题">
              <select
                value={definition.themeCodes[0] ?? "easy_daily"}
                onChange={(event) => change({ themeCodes: [event.target.value] })}
              >
                {Object.entries(themeChoices).map(([code, label]) => (
                  <option key={code} value={code}>
                    {label}
                  </option>
                ))}
              </select>
            </Field>
          </div>
          {copy && initial ? (
            <label className="outfit-confirm">
              <input
                type="checkbox"
                checked={definition.familyId === initial.workingDefinition.familyId}
                onChange={(event) =>
                  change({
                    familyId: event.target.checked
                      ? initial.workingDefinition.familyId
                      : identifier("family"),
                  })
                }
              />
              <span>与原模板归入同一穿法组，轮换时一起考虑。</span>
            </label>
          ) : null}
          <Months
            value={definition.applicableMonths}
            onChange={(applicableMonths) => change({ applicableMonths })}
          />
          <fieldset className="outfit-check-options">
            <legend>可以生成哪些配方</legend>
            {Object.entries(formulaLabels).map(([code, label]) => (
              <label key={code}>
                <input
                  type="checkbox"
                  checked={definition.formulaKinds.includes(code as PlanDefinition["formulaKind"])}
                  onChange={() => {
                    if (code === "mono" || code === "dual" || code === "triple")
                      change({
                        formulaKinds: definition.formulaKinds.includes(code)
                          ? definition.formulaKinds.filter((kind) => kind !== code)
                          : [...definition.formulaKinds, code],
                      });
                  }}
                />
                {label}
              </label>
            ))}
          </fieldset>
          <div className="outfit-section-heading">
            <h3>单品与穿法</h3>
            <span>{definition.parts.length} 件单品</span>
          </div>
          {definition.parts.map((part, index) => (
            <fieldset className="outfit-part-card" key={part.partId}>
              <legend>
                {index + 1}. {part.itemName}
              </legend>
              <PartFields value={part} onChange={(patch) => partChange(index, patch)} />
              <div className="outfit-part-footer">
                <Field label="默认颜色作用">
                  <select
                    value={part.colorRole}
                    onChange={(event) => {
                      const role = event.target.value;
                      if (isOutfitSchema("OutfitColorRole", role))
                        partChange(index, { colorRole: role });
                    }}
                  >
                    {Object.entries(colorRoleLabels).map(([code, label]) => (
                      <option key={code} value={code}>
                        {label}
                      </option>
                    ))}
                  </select>
                </Field>
                {definition.parts.length > 1 ? (
                  <button
                    type="button"
                    className="outfit-text-action"
                    onClick={() =>
                      change({ parts: definition.parts.filter((_, i) => i !== index) })
                    }
                  >
                    移除这件单品
                  </button>
                ) : null}
              </div>
            </fieldset>
          ))}
          {definition.parts.length < 12 ? (
            <button
              type="button"
              className="admin-button admin-button--quiet"
              onClick={() =>
                change({ parts: [...definition.parts, newPart("accessory", "accent")] })
              }
            >
              ＋ 添加单品
            </button>
          ) : null}
          <Field label="这套搭配适合什么需要">
            <textarea
              required
              maxLength={200}
              value={definition.purpose}
              onChange={(event) => change({ purpose: event.target.value })}
            />
          </Field>
          <Field label="一句搭配要点">
            <textarea
              required
              maxLength={300}
              value={definition.tip}
              onChange={(event) => change({ tip: event.target.value })}
            />
          </Field>
          <Field label="替代办法">
            <textarea
              maxLength={200}
              value={definition.alternatives[0]?.description ?? ""}
              onChange={(event) =>
                change({
                  alternatives: event.target.value
                    ? [
                        { replaceCategory: "shoes", description: event.target.value },
                        ...definition.alternatives.slice(1),
                      ]
                    : definition.alternatives.slice(1),
                })
              }
            />
          </Field>
          <Field label="本次修改说明">
            <input
              required
              maxLength={2000}
              value={reason}
              onChange={(event) => setReason(event.target.value)}
            />
          </Field>
          <div className="outfit-editor-actions">
            <button type="submit" className="admin-button admin-button--quiet" disabled={!dirty}>
              保存编辑
            </button>
            <button
              type="button"
              className="admin-button admin-button--primary"
              onClick={(event) => {
                if (event.currentTarget.form?.reportValidity()) void save(true);
              }}
            >
              保存并启用
            </button>
          </div>
        </fieldset>
        <Messages error={mutation.error} notice={notice} />
      </form>
    </section>
  );
}

function fromTemplate(template: NonNullable<Template["selectedVersion"]>): PlanDefinition {
  const { formulaKinds, parts, ...meta } = structuredClone(template.definition);
  const formulaKind = formulaKinds.includes("dual") ? "dual" : formulaKinds[0]!;
  return {
    ...meta,
    formulaKind,
    parts: parts.map(({ colorRole, ...part }) => ({
      ...part,
      colors: [
        {
          role: colorRole,
          colorCode:
            formulaKind === "mono" || colorRole === "primary"
              ? "black"
              : colorRole === "secondary"
                ? "white"
                : formulaKind === "triple"
                  ? "red"
                  : "black",
        },
      ],
    })),
  };
}

export function PlanEditor({
  template,
  session,
  onBack,
  onSaved,
}: {
  template: NonNullable<Template["selectedVersion"]>;
  session: AdminSession;
  onBack: () => void;
  onSaved: (plan: Plan) => void;
}) {
  const [definition, setDefinition] = useState(() => fromTemplate(template));
  const [reason, setReason] = useState("保存可重复使用的配色方案");
  const mutation = useLibraryMutation(session);
  const initialDefinition = useRef(JSON.stringify(definition));
  useLibraryLeaveGuard(initialDefinition.current !== JSON.stringify(definition), mutation.busy);
  async function submit(event: FormEvent) {
    event.preventDefault();
    const result = await mutation.run(
      ["create-plan", template.templateVersion, definition, reason],
      (options) =>
        outfitLibraryApi.createPlan(template.templateVersion, definition, reason, options),
    );
    if (result !== null) onSaved(result.data);
  }
  return (
    <section className="outfit-editor">
      <button
        type="button"
        className="outfit-text-action"
        disabled={mutation.busy}
        onClick={() => {
          if (
            initialDefinition.current === JSON.stringify(definition) ||
            window.confirm("配色尚未保存，确定离开？")
          )
            onBack();
        }}
      >
        ← 返回配色方案
      </button>
      <header>
        <p className="admin-kicker">COLOR PLAN</p>
        <h2>为「{template.definition.name}」配色</h2>
        <p>这里保存可重复使用的方案。具体日期是否适用，会在选用时检查。</p>
      </header>
      <form className="outfit-form" onSubmit={(event) => void submit(event)}>
        <fieldset disabled={mutation.busy}>
          <div className="outfit-form-grid">
            <Field label="方案名称">
              <input
                required
                maxLength={80}
                value={definition.name}
                onChange={(event) => setDefinition({ ...definition, name: event.target.value })}
              />
            </Field>
            <Field label="配方类型">
              <select
                value={definition.formulaKind}
                onChange={(event) => {
                  const formulaKind = event.target.value;
                  if (formulaKind === "mono" || formulaKind === "dual" || formulaKind === "triple")
                    setDefinition({ ...definition, formulaKind });
                }}
              >
                {template.definition.formulaKinds.map((kind) => (
                  <option value={kind} key={kind}>
                    {formulaLabels[kind]}
                  </option>
                ))}
              </select>
            </Field>
          </div>
          <ColorChips parts={definition.parts} />
          {definition.parts.map((part, index) => (
            <fieldset className="outfit-part-card" key={part.partId}>
              <legend>{part.itemName}</legend>
              <p className="outfit-muted">
                {part.silhouette} · {part.material} · {part.wearingMethod}
              </p>
              <ColorFields
                part={part}
                onChange={(value) =>
                  setDefinition({
                    ...definition,
                    parts: definition.parts.map((old, i) => (i === index ? value : old)),
                  })
                }
              />
            </fieldset>
          ))}
          <Field label="搭配要点">
            <textarea
              required
              maxLength={300}
              value={definition.tip}
              onChange={(event) => setDefinition({ ...definition, tip: event.target.value })}
            />
          </Field>
          <Field label="保存说明">
            <input
              required
              maxLength={2000}
              value={reason}
              onChange={(event) => setReason(event.target.value)}
            />
          </Field>
          <div className="outfit-editor-actions">
            <button type="submit" className="admin-button admin-button--primary">
              {mutation.busy ? "正在保存…" : "保存配色方案"}
            </button>
          </div>
        </fieldset>
        <Messages error={mutation.error} />
      </form>
    </section>
  );
}

export function ImageEditor({
  image,
  etag: initialEtag,
  plans: initialPlans,
  planCursor: initialPlanCursor,
  session,
  onBack,
  onChanged,
}: {
  image: ImageProfile;
  etag: string;
  plans: Plan[];
  planCursor: string | null;
  session: AdminSession;
  onBack: () => void;
  onChanged: () => void;
}) {
  const [plans, setPlans] = useState(initialPlans);
  const [planCursor, setPlanCursor] = useState(initialPlanCursor);
  const [loadingPlans, setLoadingPlans] = useState(false);
  const [planError, setPlanError] = useState<string | null>(null);
  const unauthorized = useAdminUnauthorizedHandler();
  const blank = (): ImageDefinition => {
    const { colorRole, ...part } = newPart("top", "primary");
    return {
      planVersions: [],
      parts: [{ ...part, colors: [{ colorCode: "black", role: colorRole }] }],
      scenario: { code: "daily", label: "日常" },
      applicableMonths: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12],
      weight: "medium",
      composition: "full_body",
      imageGroupId: image.assetId,
      note: "",
    };
  };
  const [definition, setDefinition] = useState<ImageDefinition>(() =>
    image.profile ? structuredClone(image.profile.definition) : blank(),
  );
  const [confirmed, setConfirmed] = useState(image.profile?.confirmed ?? false);
  const [reuseEnabled, setReuseEnabled] = useState(image.profile?.reuseEnabled ?? true);
  const [etag, setEtag] = useState(initialEtag);
  const [sourcePlan, setSourcePlan] = useState(
    image.profile?.definition.planVersions[0] ?? plans[0]?.planVersion ?? "",
  );
  const [reason, setReason] = useState("核对图片中的实际单品与配色");
  const [notice, setNotice] = useState<string | null>(null);
  const mutation = useLibraryMutation(session);
  const [inspectionState, setInspectionState] = useState({ dirty: false, busy: false });
  const [imageTab, setImageTab] = useState<"classification" | "inspection">("classification");
  const [inspectionOpened, setInspectionOpened] = useState(false);
  const savedDefinition = useRef(JSON.stringify([definition, confirmed, reuseEnabled]));
  useLibraryLeaveGuard(
    savedDefinition.current !== JSON.stringify([definition, confirmed, reuseEnabled]) ||
      inspectionState.dirty,
    mutation.busy || inspectionState.busy,
  );
  const change = (patch: Partial<ImageDefinition>) => {
    setDefinition((old) => ({ ...old, ...patch }));
    setConfirmed(false);
    setNotice(null);
  };
  function copyPlan() {
    const plan = plans.find((item) => item.planVersion === sourcePlan);
    if (!plan) return;
    change({
      planVersions: [plan.planVersion],
      parts: structuredClone(plan.definition.parts),
      scenario: plan.definition.scenario,
      applicableMonths: [...plan.definition.applicableMonths],
      weight: plan.definition.weight,
      imageGroupId: `outfit-group-${plan.signature.slice(0, 40)}`,
    });
  }
  async function submit(event: FormEvent) {
    event.preventDefault();
    const result = await mutation.run(
      ["save-image", image.assetId, definition, confirmed, reuseEnabled, reason],
      (options) =>
        outfitLibraryApi.saveImage(
          image.assetId,
          definition,
          confirmed,
          reuseEnabled,
          reason,
          options,
        ),
      etag,
    );
    if (result) {
      setEtag(result.response.headers.get("ETag") ?? etag);
      savedDefinition.current = JSON.stringify([definition, confirmed, reuseEnabled]);
      onChanged();
      setNotice(
        result.data.reuseEligibility.eligible
          ? "分类已保存，这张图片已具备复用资格。"
          : `分类已保存：${result.data.reuseEligibility.reasons.map((reason) => reasonLabels[reason]).join("、")}。`,
      );
    }
  }
  async function morePlans() {
    if (!planCursor || loadingPlans) return;
    setLoadingPlans(true);
    setPlanError(null);
    const result = await outfitLibraryApi.plans({ limit: 50, cursor: planCursor });
    if (result.ok) {
      setPlans((old) => [
        ...new Map([...old, ...result.data.items].map((plan) => [plan.planVersion, plan])).values(),
      ]);
      setPlanCursor(result.data.nextCursor);
    } else if (!unauthorized(result.error.status)) setPlanError(describeLibraryError(result.error));
    setLoadingPlans(false);
  }
  return (
    <section className="outfit-editor">
      <button
        type="button"
        className="outfit-text-action"
        disabled={mutation.busy || inspectionState.busy}
        onClick={() => {
          if (
            (savedDefinition.current === JSON.stringify([definition, confirmed, reuseEnabled]) &&
              !inspectionState.dirty) ||
            window.confirm("图片分类或检查尚未保存，确定离开？")
          )
            onBack();
        }}
      >
        ← 返回图库
      </button>
      <header>
        <p className="admin-kicker">IMAGE CLASSIFICATION</p>
        <h2>整理图片</h2>
        <p>记录图片里实际出现的衣物，再核对它适用于哪些方案。</p>
      </header>
      <div className="outfit-image-editor-layout">
        <div className="outfit-image-reference">
          <img
            src={`/admin/api/v1/image-assets/${encodeURIComponent(image.assetId)}/preview`}
            alt="正在整理的穿搭图片"
          />
          <p>以实际图片为准，方案可以帮助填写。</p>
        </div>
        <div className="outfit-image-management">
          <div className="outfit-tabs" role="tablist" aria-label="图片维护内容">
            {(["classification", "inspection"] as const).map((tab, index) => (
              <button
                key={tab}
                type="button"
                role="tab"
                id={`image-tab-${tab}`}
                aria-controls={`image-panel-${tab}`}
                aria-selected={imageTab === tab}
                tabIndex={imageTab === tab ? 0 : -1}
                onClick={() => {
                  setImageTab(tab);
                  if (tab === "inspection") setInspectionOpened(true);
                }}
                onKeyDown={(event) => {
                  if (!["ArrowLeft", "ArrowRight", "Home", "End"].includes(event.key)) return;
                  event.preventDefault();
                  const next =
                    event.key === "Home"
                      ? "classification"
                      : event.key === "End"
                        ? "inspection"
                        : index === 0
                          ? "inspection"
                          : "classification";
                  setImageTab(next);
                  if (next === "inspection") setInspectionOpened(true);
                  document.getElementById(`image-tab-${next}`)?.focus();
                }}
              >
                {tab === "classification" ? "图片分类" : "素材检查"}
              </button>
            ))}
          </div>
          <div
            id="image-panel-classification"
            role="tabpanel"
            aria-labelledby="image-tab-classification"
            hidden={imageTab !== "classification"}
          >
            <form className="outfit-form" onSubmit={(event) => void submit(event)}>
              <fieldset disabled={mutation.busy}>
                <div className="outfit-plan-copy">
                  <Field label="选择参考方案">
                    <select
                      value={sourcePlan}
                      onChange={(event) => setSourcePlan(event.target.value)}
                    >
                      <option value="">暂不选择</option>
                      {plans.map((plan) => (
                        <option value={plan.planVersion} key={plan.planVersion}>
                          {plan.definition.name} · {planColorNames(plan.definition.parts)}
                        </option>
                      ))}
                    </select>
                  </Field>
                  <button
                    type="button"
                    className="admin-button admin-button--quiet"
                    disabled={!sourcePlan}
                    onClick={copyPlan}
                  >
                    按这套方案填写
                  </button>
                </div>
                {planCursor ? (
                  <button
                    type="button"
                    className="outfit-text-action"
                    disabled={loadingPlans}
                    onClick={() => void morePlans()}
                  >
                    {loadingPlans ? "正在加载…" : "加载更多参考方案"}
                  </button>
                ) : null}
                {planError ? (
                  <p className="outfit-message outfit-message--error" role="alert">
                    {planError}
                  </p>
                ) : null}
                <Field label="图片用途">
                  <select
                    value={definition.composition}
                    onChange={(event) => {
                      const composition = event.target.value;
                      if (
                        composition === "full_body" ||
                        composition === "detail" ||
                        composition === "outfit_board"
                      )
                        change({ composition });
                    }}
                  >
                    <option value="full_body">完整穿搭图</option>
                    <option value="detail">局部细节图</option>
                    <option value="outfit_board">单品搭配板</option>
                  </select>
                </Field>
                <Field label="穿着厚度">
                  <select
                    value={definition.weight}
                    onChange={(event) => {
                      const weight = event.target.value;
                      if (isOutfitSchema("OutfitWeight", weight)) change({ weight });
                    }}
                  >
                    {Object.entries(weightLabels).map(([code, label]) => (
                      <option key={code} value={code}>
                        {label}
                      </option>
                    ))}
                  </select>
                </Field>
                <Months
                  value={definition.applicableMonths}
                  onChange={(applicableMonths) => change({ applicableMonths })}
                />
                {definition.parts.map((part, index) => (
                  <fieldset className="outfit-part-card" key={part.partId}>
                    <legend>{part.itemName}</legend>
                    <PartFields
                      value={part}
                      onChange={(patch) =>
                        change({
                          parts: definition.parts.map((old, i) =>
                            i === index ? { ...old, ...patch } : old,
                          ),
                        })
                      }
                    />
                    <ColorFields
                      part={part}
                      onChange={(value) =>
                        change({
                          parts: definition.parts.map((old, i) => (i === index ? value : old)),
                        })
                      }
                    />
                    {definition.parts.length > 1 ? (
                      <button
                        type="button"
                        className="outfit-text-action"
                        onClick={() =>
                          change({ parts: definition.parts.filter((_, i) => i !== index) })
                        }
                      >
                        图片中没有这件，移除
                      </button>
                    ) : null}
                  </fieldset>
                ))}
                {definition.parts.length < 12 ? (
                  <button
                    className="admin-button admin-button--quiet"
                    type="button"
                    onClick={() => {
                      const { colorRole, ...part } = newPart("accessory", "accent");
                      change({
                        parts: [
                          ...definition.parts,
                          { ...part, colors: [{ colorCode: "black", role: colorRole }] },
                        ],
                      });
                    }}
                  >
                    ＋ 添加实际单品
                  </button>
                ) : null}
                <fieldset className="outfit-plan-associations">
                  <legend>关联配色方案</legend>
                  {plans.length === 0 ? (
                    <p>先在搭配库保存配色方案，再进行关联。</p>
                  ) : (
                    plans.map((plan) => (
                      <label key={plan.planVersion}>
                        <input
                          type="checkbox"
                          checked={definition.planVersions.includes(plan.planVersion)}
                          onChange={() =>
                            change({
                              planVersions: definition.planVersions.includes(plan.planVersion)
                                ? definition.planVersions.filter((id) => id !== plan.planVersion)
                                : [...definition.planVersions, plan.planVersion],
                            })
                          }
                        />
                        {plan.definition.name}
                      </label>
                    ))
                  )}
                </fieldset>
                <Field label="分类备注">
                  <textarea
                    maxLength={1000}
                    value={definition.note}
                    onChange={(event) => change({ note: event.target.value })}
                  />
                </Field>
                <label className="outfit-confirm">
                  <input
                    type="checkbox"
                    checked={confirmed}
                    disabled={definition.planVersions.length === 0}
                    onChange={(event) => setConfirmed(event.target.checked)}
                  />
                  <span>已核对图片的实际单品、颜色和穿法与关联方案一致。</span>
                </label>
                <label className="outfit-confirm">
                  <input
                    type="checkbox"
                    checked={reuseEnabled}
                    onChange={(event) => setReuseEnabled(event.target.checked)}
                  />
                  <span>满足素材检查条件后，允许后续复用。</span>
                </label>
                <Field label="本次修改说明">
                  <input
                    required
                    maxLength={2000}
                    value={reason}
                    onChange={(event) => setReason(event.target.value)}
                  />
                </Field>
                <div className="outfit-editor-actions">
                  <button className="admin-button admin-button--primary" type="submit">
                    {mutation.busy ? "正在保存…" : "保存图片分类"}
                  </button>
                </div>
              </fieldset>
              <Messages error={mutation.error} notice={notice} />
            </form>
          </div>
          <div
            id="image-panel-inspection"
            role="tabpanel"
            aria-labelledby="image-tab-inspection"
            hidden={imageTab !== "inspection"}
          >
            {inspectionOpened ? (
              <ImageInspections
                assetId={image.assetId}
                session={session}
                onChanged={onChanged}
                onState={setInspectionState}
              />
            ) : null}
          </div>
        </div>
      </div>
    </section>
  );
}
