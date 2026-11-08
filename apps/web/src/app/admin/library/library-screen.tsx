"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";

import type { AdminSession } from "../admin-api";
import { AdminSessionGate } from "../admin-session-gate";
import { useAdminUnauthorizedHandler } from "../use-admin-unauthorized-handler";
import {
  ColorChips,
  ImageEditor,
  PlanEditor,
  TemplateEditor,
  useLibraryMutation,
} from "./library-forms";
import { colorName, reasonLabels, weightLabels } from "./outfit-library-labels";
import {
  describeLibraryError,
  outfitLibraryApi,
  type ImageProfile,
  type Plan,
  type Template,
  type Use,
} from "./outfit-library-api";

import { LibraryFilters } from "./library-filters";
import { LibraryImageUpload } from "./image-upload";
import { ManualImagePromptButton } from "./manual-image-prompt-dialog";
import { useLibraryCatalogue, type LibraryTab as Tab } from "./use-library-catalogue";
type View =
  | { kind: "list" }
  | { kind: "upload" }
  | { kind: "template"; template?: Template; etag?: string; copy?: boolean }
  | { kind: "plans"; template: Template }
  | { kind: "image"; image: ImageProfile; etag: string; plans: Plan[]; planCursor: string | null }
  | { kind: "uses"; image: ImageProfile; uses: Use[]; cursor: string | null };

function ImagePreview({ image }: { image: ImageProfile }) {
  const [failed, setFailed] = useState(false);
  return (
    <div className="outfit-image-preview">
      {failed ? (
        <div className="outfit-image-fallback">
          <span>图片暂时无法预览</span>
          {image.profile ? <ColorChips parts={image.profile.definition.parts} /> : null}
        </div>
      ) : (
        <img
          src={`/admin/api/v1/image-assets/${encodeURIComponent(image.assetId)}/preview`}
          alt={
            image.profile?.definition.parts.map((part) => part.itemName).join("、") ||
            "待整理的穿搭图片"
          }
          loading="lazy"
          onError={() => setFailed(true)}
        />
      )}
    </div>
  );
}

function PlansPanel({
  template,
  session,
  onBack,
}: {
  template: Template;
  session: AdminSession;
  onBack: () => void;
}) {
  const [plans, setPlans] = useState<Plan[]>([]);
  const [cursor, setCursor] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [editing, setEditing] = useState(false);
  const [revision, setRevision] = useState(0);
  const unauthorized = useAdminUnauthorizedHandler();
  useEffect(() => {
    let ignored = false;
    if (!template.selectedVersion) {
      setLoading(false);
      return;
    }
    void outfitLibraryApi
      .plans({ templateVersion: template.selectedVersion.templateVersion, limit: 20 })
      .then((result) => {
        if (ignored) return;
        if (!result.ok) {
          if (!unauthorized(result.error.status)) setError(describeLibraryError(result.error));
        } else {
          setPlans(result.data.items);
          setCursor(result.data.nextCursor);
          setError(null);
        }
        setLoading(false);
      });
    return () => {
      ignored = true;
    };
  }, [template.selectedVersion, revision, unauthorized]);
  async function more() {
    if (!cursor || !template.selectedVersion) return;
    setLoading(true);
    const result = await outfitLibraryApi.plans({
      templateVersion: template.selectedVersion.templateVersion,
      limit: 20,
      cursor,
    });
    if (result.ok) {
      setPlans((old) => [...old, ...result.data.items]);
      setCursor(result.data.nextCursor);
    } else if (!unauthorized(result.error.status)) setError(describeLibraryError(result.error));
    setLoading(false);
  }
  if (editing && template.selectedVersion)
    return (
      <PlanEditor
        template={template.selectedVersion}
        session={session}
        onBack={() => setEditing(false)}
        onSaved={() => {
          setEditing(false);
          setRevision((value) => value + 1);
        }}
      />
    );
  return (
    <section className="outfit-plans">
      <button className="outfit-text-action" type="button" onClick={onBack}>
        ← 返回搭配库
      </button>
      <div className="outfit-section-heading">
        <div>
          <p className="admin-kicker">COLOR PLANS</p>
          <h2>{template.selectedVersion?.definition.name ?? template.workingDefinition.name}</h2>
          <p>同一种穿法，可以保存多套配色。</p>
        </div>
        <button
          type="button"
          className="admin-button admin-button--primary"
          disabled={!template.selectedVersion}
          onClick={() => setEditing(true)}
        >
          新建配色方案
        </button>
      </div>
      {!template.selectedVersion ? (
        <p className="outfit-message">请先把模板保存为可使用的版本。</p>
      ) : null}
      {error ? (
        <p role="alert" className="outfit-message outfit-message--error">
          {error}
        </p>
      ) : null}
      {loading && plans.length === 0 ? <p role="status">正在读取配色方案…</p> : null}
      {!loading && plans.length === 0 && !error ? (
        <div className="outfit-empty">
          <h3>还没有配色方案</h3>
          <p>为模板选择具体颜色，保存后就可以关联图片。</p>
        </div>
      ) : null}
      <div className="outfit-cards">
        {plans.map((plan) => (
          <article className="outfit-card" key={plan.planVersion}>
            <span className="outfit-eyebrow">
              {plan.definition.scenario.label} · {weightLabels[plan.definition.weight]}
            </span>
            <h3>{plan.definition.name}</h3>
            <ColorChips parts={plan.definition.parts} />
            <ul>
              {plan.definition.parts.map((part) => (
                <li key={part.partId}>
                  <strong>{part.itemName}</strong>
                  <span>{part.colors.map((color) => colorName(color.colorCode)).join(" / ")}</span>
                </li>
              ))}
            </ul>
            <p className="outfit-card-note">{plan.definition.tip}</p>
            <ManualImagePromptButton
              source={{ kind: "plan", definition: plan.definition, label: "已保存配色方案" }}
            />
          </article>
        ))}
      </div>
      {cursor ? (
        <button
          className="admin-button admin-button--quiet"
          disabled={loading}
          onClick={() => void more()}
          type="button"
        >
          继续加载方案
        </button>
      ) : null}
    </section>
  );
}

function LibraryContent({ session, initialTab }: { session: AdminSession; initialTab: Tab }) {
  const router = useRouter();
  const [tab, setTab] = useState<Tab>(initialTab);
  const [view, setView] = useState<View>({ kind: "list" });
  const [revision, setRevision] = useState(0);
  const { filters, setFilters, list, loadMore, loadingMore, moreError } = useLibraryCatalogue(
    tab,
    revision,
  );
  const [opening, setOpening] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const ticket = useRef(0);
  useEffect(() => {
    ticket.current += 1;
    setTab(initialTab);
    setView({ kind: "list" });
    setOpening(false);
    setNotice(null);
    setActionError(null);
  }, [initialTab]);
  const selectTab = (next: Tab) => {
    ticket.current += 1;
    setTab(next);
    setNotice(null);
    setOpening(false);
    setActionError(null);
    router.push(next === "images" ? "/admin/library?tab=images" : "/admin/library", {
      scroll: false,
    });
  };
  const unauthorized = useAdminUnauthorizedHandler();
  const mutation = useLibraryMutation(session);
  const refresh = () => setRevision((value) => value + 1);
  const back = () => {
    setView({ kind: "list" });
    setActionError(null);
    refresh();
  };
  async function openTemplate(template: Template, kind: "template" | "plans", copy = false) {
    const currentTicket = ++ticket.current;
    setOpening(true);
    setActionError(null);
    const result = await outfitLibraryApi.template(template.templateId);
    if (currentTicket !== ticket.current) return;
    if (result.ok)
      setView(
        kind === "plans"
          ? { kind, template: result.data }
          : {
              kind,
              template: result.data,
              etag: result.response.headers.get("ETag") ?? undefined,
              copy,
            },
      );
    else if (!unauthorized(result.error.status)) setActionError(describeLibraryError(result.error));
    setOpening(false);
  }

  async function availability(template: Template) {
    const latest = await outfitLibraryApi.template(template.templateId);
    if (!latest.ok) {
      if (!unauthorized(latest.error.status)) setActionError(describeLibraryError(latest.error));
      return;
    }
    const enabled = !latest.data.enabled;
    const result = await mutation.run(
      ["availability", template.templateId, enabled],
      (options) =>
        outfitLibraryApi.availability(
          template.templateId,
          enabled,
          enabled ? "恢复后续选用" : "暂停后续选用",
          options,
        ),
      latest.response.headers.get("ETag") ?? undefined,
    );
    if (result) {
      setNotice(enabled ? "模板已启用。" : "已暂停后续选用，已有内容继续保留。");
      refresh();
    }
  }

  async function openImage(image: Pick<ImageProfile, "assetId">): Promise<string | null> {
    const currentTicket = ++ticket.current;
    setOpening(true);
    setActionError(null);
    const failed = (error: Parameters<typeof describeLibraryError>[0]) => {
      const message = describeLibraryError(error);
      if (!unauthorized(error.status)) setActionError(message);
      setOpening(false);
      return message;
    };
    const selected = await outfitLibraryApi.image(image.assetId);
    if (currentTicket !== ticket.current) return null;
    if (!selected.ok) return failed(selected.error);
    const result = await outfitLibraryApi.plans({ limit: 50 });
    if (currentTicket !== ticket.current) return null;
    if (!result.ok) return failed(result.error);
    const plans = [...result.data.items];
    for (const id of selected.data.profile?.definition.planVersions ?? []) {
      if (plans.some((plan) => plan.planVersion === id)) continue;
      const existing = await outfitLibraryApi.plan(id);
      if (currentTicket !== ticket.current) return null;
      if (!existing.ok) return failed(existing.error);
      plans.push(existing.data);
    }
    setView({
      kind: "image",
      image: selected.data,
      etag: selected.response.headers.get("ETag")!,
      plans,
      planCursor: result.data.nextCursor,
    });
    setOpening(false);
    return null;
  }

  async function openUses(image: ImageProfile) {
    setOpening(true);
    setActionError(null);
    const result = await outfitLibraryApi.uses({ assetId: image.assetId, limit: 50 });
    if (result.ok)
      setView({ kind: "uses", image, uses: result.data.items, cursor: result.data.nextCursor });
    else if (!unauthorized(result.error.status)) setActionError(describeLibraryError(result.error));
    setOpening(false);
  }

  if (view.kind === "upload")
    return (
      <LibraryImageUpload
        session={session}
        onBack={back}
        onClassify={(assetId) => openImage({ assetId })}
      />
    );
  if (view.kind === "template")
    return (
      <TemplateEditor
        key={`${view.template?.templateId ?? "new"}:${view.copy ?? false}`}
        initial={view.template}
        initialEtag={view.etag}
        copy={view.copy}
        session={session}
        onBack={back}
        onChanged={refresh}
      />
    );
  if (view.kind === "plans")
    return <PlansPanel template={view.template} session={session} onBack={back} />;
  if (view.kind === "image")
    return (
      <ImageEditor
        key={view.image.assetId}
        image={view.image}
        etag={view.etag}
        plans={view.plans}
        planCursor={view.planCursor}
        session={session}
        onBack={back}
        onChanged={refresh}
      />
    );
  if (view.kind === "uses")
    return (
      <section className="outfit-uses">
        <button type="button" className="outfit-text-action" onClick={back}>
          ← 返回图库
        </button>
        <h2>这张图片的使用记录</h2>
        <p className="outfit-muted">预留与发布记录分别展示，旧图片的未知信息不会补成实际使用。</p>
        {view.uses.length === 0 ? (
          <div className="outfit-empty">
            <h3>暂无可确认的使用记录</h3>
          </div>
        ) : (
          <div className="outfit-use-list">
            {view.uses.map((use) => (
              <article key={use.useId}>
                <strong>{use.fortuneDate}</strong>
                <span>
                  {
                    {
                      reserved: "已预留",
                      published:
                        use.publishedAssetIds !== undefined &&
                        !use.publishedAssetIds.includes(view.image.assetId)
                          ? "已发布，原图未使用"
                          : "已发布使用",
                      released: "已释放",
                      replacement_required: "等待替换",
                    }[use.status]
                  }
                </span>
                <p>{use.reason}</p>
                {use.origin === "legacy_import" || use.origin === "legacy_content" ? (
                  <small>旧内容记录，具体方案未知</small>
                ) : null}
                {use.publishedAssetIds !== undefined ? (
                  <small>
                    {use.publishedAssetIds.includes(view.image.assetId)
                      ? "这张图曾用于发布。"
                      : "本次发布未使用这张原图。"}
                  </small>
                ) : null}
              </article>
            ))}
          </div>
        )}
        {view.cursor ? (
          <button
            type="button"
            className="admin-button admin-button--quiet"
            disabled={opening}
            onClick={async () => {
              setOpening(true);
              const result = await outfitLibraryApi.uses({
                assetId: view.image.assetId,
                limit: 50,
                cursor: view.cursor!,
              });
              if (result.ok)
                setView({
                  ...view,
                  uses: [...view.uses, ...result.data.items],
                  cursor: result.data.nextCursor,
                });
              else if (!unauthorized(result.error.status))
                setActionError(describeLibraryError(result.error));
              setOpening(false);
            }}
          >
            继续加载记录
          </button>
        ) : null}
        {actionError ? <p role="alert">{actionError}</p> : null}
      </section>
    );

  return (
    <section className="outfit-library">
      <header className="outfit-library-header">
        <div>
          <p className="admin-kicker">CONTENT COLLECTION</p>
          <h1>{tab === "templates" ? "搭配库" : "图库"}</h1>
          <p>管理好穿的方案，积累可重复使用的图片。</p>
        </div>
        {tab === "templates" ? (
          <button
            type="button"
            className="admin-button admin-button--primary"
            onClick={() => setView({ kind: "template" })}
          >
            ＋ 新建搭配模板
          </button>
        ) : (
          <button
            type="button"
            className="admin-button admin-button--primary"
            onClick={() => {
              ticket.current += 1;
              setOpening(false);
              setView({ kind: "upload" });
            }}
          >
            上传图片
          </button>
        )}
      </header>
      <div className="outfit-tabs" role="tablist" aria-label="内容与素材">
        <button
          type="button"
          role="tab"
          aria-selected={tab === "templates"}
          onClick={() => {
            selectTab("templates");
          }}
        >
          搭配库
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={tab === "images"}
          onClick={() => {
            selectTab("images");
          }}
        >
          图库
        </button>
      </div>
      <LibraryFilters
        tab={tab}
        value={filters}
        onChange={setFilters}
        onRefresh={refresh}
        loading={list.kind === "loading"}
      />
      {actionError || mutation.error || moreError ? (
        <p className="outfit-message outfit-message--error" role="alert">
          {actionError ?? mutation.error ?? moreError}
        </p>
      ) : null}
      {notice ? (
        <p className="outfit-message" role="status">
          {notice}
        </p>
      ) : null}
      {list.kind === "loading" ? (
        <div className="outfit-empty" role="status">
          <span className="outfit-loading-mark" />
          正在读取{tab === "templates" ? "搭配模板" : "图片"}…
        </div>
      ) : null}
      {list.kind === "error" ? (
        <div className="outfit-empty">
          <h2>暂时无法读取内容</h2>
          <p role="alert">{list.message}</p>
          <button type="button" className="admin-button admin-button--quiet" onClick={refresh}>
            重新读取
          </button>
        </div>
      ) : null}
      {list.kind === "ready" && list.templates.length + list.images.length === 0 ? (
        <div className="outfit-empty">
          <h2>{tab === "templates" ? "还没有匹配的搭配模板" : "还没有匹配的图片"}</h2>
          <p>
            {tab === "templates"
              ? "调整筛选条件，或创建一套新的穿法。"
              : "已上传的图片会出现在这里，核对分类后可加入复用集合。"}
          </p>
        </div>
      ) : null}
      {list.kind === "ready" ? (
        <>
          <p className="outfit-result-count">
            已加载 {tab === "templates" ? list.templates.length : list.images.length} 条
            {list.cursor ? " · 还有更多" : ""}
          </p>
          {tab === "templates" ? (
            <div className="outfit-cards">
              {list.templates.map((template) => (
                <article className="outfit-card" key={template.templateId}>
                  <div className="outfit-card-top">
                    <span className="outfit-eyebrow">
                      {template.workingDefinition.audience.label} ·{" "}
                      {template.workingDefinition.scenario.label} ·{" "}
                      {weightLabels[template.workingDefinition.weight]}
                    </span>
                    <span
                      className={`outfit-badge ${template.enabled ? "outfit-badge--ready" : ""}`}
                    >
                      {template.enabled ? "已启用" : "未启用"}
                    </span>
                  </div>
                  <h2>{template.workingDefinition.name}</h2>
                  <p className="outfit-card-purpose">{template.workingDefinition.purpose}</p>
                  <ul>
                    {template.workingDefinition.parts.map((part) => (
                      <li key={part.partId}>
                        <strong>{part.itemName}</strong>
                        <span>{part.silhouette}</span>
                      </li>
                    ))}
                  </ul>
                  <p className="outfit-month-caption">
                    适用 {template.workingDefinition.applicableMonths.join("、")} 月
                  </p>
                  {template.selectedVersion &&
                  JSON.stringify(template.workingDefinition) !==
                    JSON.stringify(template.selectedVersion.definition) ? (
                    <p className="outfit-pending-note">有尚未启用的编辑</p>
                  ) : null}
                  <div className="outfit-card-actions">
                    <button
                      type="button"
                      className="admin-button admin-button--quiet"
                      disabled={opening}
                      onClick={() => void openTemplate(template, "template")}
                    >
                      编辑模板
                    </button>
                    <button
                      type="button"
                      className="admin-button admin-button--primary"
                      disabled={opening || !template.selectedVersion}
                      onClick={() => void openTemplate(template, "plans")}
                    >
                      配色方案
                    </button>
                  </div>
                  <div className="outfit-card-secondary">
                    <ManualImagePromptButton
                      source={{
                        kind: "template",
                        definition: template.workingDefinition,
                        label:
                          template.selectedVersion &&
                          JSON.stringify(template.workingDefinition) ===
                            JSON.stringify(template.selectedVersion.definition)
                            ? template.enabled
                              ? "已启用模板"
                              : "已保存模板"
                            : "模板工作稿",
                      }}
                    />
                    <button
                      type="button"
                      className="outfit-text-action"
                      disabled={opening}
                      onClick={() => void openTemplate(template, "template", true)}
                    >
                      以此新建
                    </button>
                    <button
                      type="button"
                      className="outfit-text-action"
                      disabled={mutation.busy || !template.selectedVersion}
                      onClick={() => void availability(template)}
                    >
                      {template.enabled ? "暂停后续选用" : "恢复选用"}
                    </button>
                  </div>
                </article>
              ))}
            </div>
          ) : (
            <div className="outfit-image-cards">
              {list.images.map((image) => (
                <article className="outfit-image-card" key={image.assetId}>
                  <ImagePreview image={image} />
                  <div className="outfit-image-card-body">
                    <span
                      className={`outfit-badge ${image.reuseEligibility.eligible ? "outfit-badge--ready" : ""}`}
                    >
                      {image.reuseEligibility.eligible
                        ? image.profile?.definition.composition === "detail"
                          ? "可作细节图"
                          : "可复用"
                        : "待整理或已暂停"}
                    </span>
                    <h2>
                      {image.profile
                        ? image.profile.definition.parts.map((part) => part.itemName).join(" · ")
                        : "待整理图片"}
                    </h2>
                    {image.profile ? (
                      <ColorChips parts={image.profile.definition.parts} />
                    ) : (
                      <p className="outfit-muted">还没有确认图片中的单品与颜色。</p>
                    )}
                    {image.reuseEligibility.reasons.length ? (
                      <p className="outfit-image-reasons">
                        {image.reuseEligibility.reasons
                          .map((reason) => reasonLabels[reason])
                          .join(" · ")}
                      </p>
                    ) : null}
                    <p className="outfit-muted">
                      {image.lastUsedDate
                        ? `最近发布使用：${image.lastUsedDate}`
                        : "暂无已知发布使用日期"}
                      {image.reservedDates.length > 0 ? " · 有日期预留" : ""}
                    </p>
                    <div className="outfit-card-actions">
                      <button
                        type="button"
                        className="admin-button admin-button--primary"
                        disabled={opening}
                        onClick={() => void openImage(image)}
                      >
                        整理图片
                      </button>
                      <button
                        type="button"
                        className="admin-button admin-button--quiet"
                        disabled={opening}
                        onClick={() => void openUses(image)}
                      >
                        使用记录
                      </button>
                    </div>
                  </div>
                </article>
              ))}
            </div>
          )}
          {list.cursor ? (
            <div className="outfit-load-more">
              <button
                type="button"
                className="admin-button admin-button--quiet"
                disabled={opening || loadingMore}
                onClick={() => void loadMore()}
              >
                {loadingMore ? "正在读取…" : "继续加载"}
              </button>
            </div>
          ) : null}
        </>
      ) : null}
    </section>
  );
}

export function OutfitLibraryScreen({ initialTab = "templates" }: { initialTab?: Tab }) {
  return (
    <AdminSessionGate>
      {(session) => <LibraryContent session={session} initialTab={initialTab} />}
    </AdminSessionGate>
  );
}
