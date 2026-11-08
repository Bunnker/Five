"use client";
import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import type { components } from "@five/api-contract";
import { useAdminSession } from "../admin-session-context";
import { userAdminRequest } from "./user-api";
import "./users.css";
type S = components["schemas"];
const audienceLabel = { all: "都看", women: "女装", men: "男装" };
const statusLabel = { active: "正常", suspended: "已停用", closed: "已注销" };
const feedbackLabel = { received: "待处理", in_progress: "处理中", resolved: "已解决" };
const actionLabel = {
  revoke_sessions: "退出全部会话",
  suspend: "停用账号",
  restore: "恢复账号",
  complete_deletion: "处理注销申请",
};
function time(value: string) {
  return new Intl.DateTimeFormat("zh-CN", {
    timeZone: "Asia/Shanghai",
    dateStyle: "medium",
    timeStyle: "short",
  }).format(new Date(value));
}
function UserFeedbackRows({
  page,
  onSave,
  busy,
}: {
  page: S["UserFeedbackList"] | null;
  onSave: (
    item: S["UserFeedback"],
    status: S["UserFeedback"]["status"],
    note: string,
  ) => Promise<void>;
  busy: boolean;
}) {
  return (
    <div className="users-feedback">
      {page?.items.map((item) => (
        <FeedbackCard key={`${item.id}:${item.revision}`} item={item} onSave={onSave} busy={busy} />
      ))}
      {page?.items.length === 0 ? <p className="users-empty">暂无用户反馈</p> : null}
    </div>
  );
}
function FeedbackCard({
  item,
  onSave,
  busy,
}: {
  item: S["UserFeedback"];
  onSave: (
    item: S["UserFeedback"],
    status: S["UserFeedback"]["status"],
    note: string,
  ) => Promise<void>;
  busy: boolean;
}) {
  const [status, setStatus] = useState(item.status),
    [note, setNote] = useState(item.handlingNote);
  return (
    <article className="users-feedback-card">
      <div className="users-row">
        <strong>{feedbackLabel[item.status]}</strong>
        <span>{time(item.createdAt)}</span>
      </div>
      <p className="users-message">{item.message}</p>
      <div className="users-row">
        <Link href={`/admin/calendar/${item.fortuneDate}`}>查看{item.fortuneDate}内容 →</Link>
        {item.userId ? <Link href={`/admin/users/${item.userId}`}>查看用户</Link> : null}
      </div>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void onSave(item, status, note);
        }}
      >
        <label>
          处理状态
          <select value={status} onChange={(e) => setStatus(e.target.value as typeof status)}>
            {Object.entries(feedbackLabel).map(([value, label]) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </select>
        </label>
        <label>
          给用户的答复
          <textarea
            value={note}
            onChange={(e) => setNote(e.target.value)}
            maxLength={2000}
            required
            placeholder="说明处理结果，用户可以在反馈记录中查看"
          />
        </label>
        <button disabled={busy || !note.trim()} className="users-primary">
          保存处理结果
        </button>
      </form>
    </article>
  );
}
export function UsersScreen({ userId }: { userId?: string }) {
  const { state } = useAdminSession();
  const csrf = state.kind === "authenticated" ? state.session.csrfToken : "";
  const [list, setList] = useState<S["AdminUserList"] | null>(null),
    [detail, setDetail] = useState<S["AdminUserDetail"] | null>(null),
    [feedback, setFeedback] = useState<S["UserFeedbackList"] | null>(null),
    [favorites, setFavorites] = useState<S["OutfitFavoriteList"] | null>(null),
    [recommendation, setRecommendation] = useState<S["UserRecommendation"] | null>(null);
  const [q, setQ] = useState(""),
    [search, setSearch] = useState(""),
    [status, setStatus] = useState(""),
    [audience, setAudience] = useState(""),
    [pending, setPending] = useState(false),
    [offset, setOffset] = useState(0),
    [tab, setTab] = useState<"profile" | "recommendations" | "feedback">("profile"),
    [mode, setMode] = useState<"users" | "feedback">("users"),
    [feedbackStatus, setFeedbackStatus] = useState("received"),
    [date, setDate] = useState(""),
    [message, setMessage] = useState(""),
    [loading, setLoading] = useState(false),
    [busy, setBusy] = useState(false),
    [revision, setRevision] = useState(0);
  const [action, setAction] = useState<S["AdminUserAction"]["action"]>("revoke_sessions"),
    [reason, setReason] = useState(""),
    [confirm, setConfirm] = useState("");
  const epoch = useRef(0);
  const recommendationEpoch = useRef(0);
  const requestKey = useRef<{ body: string; key: string } | null>(null);
  const keyFor = (body: unknown) => {
    const serialized = JSON.stringify(body);
    if (requestKey.current?.body !== serialized)
      requestKey.current = { body: serialized, key: crypto.randomUUID() };
    return requestKey.current.key;
  };
  const refresh = () => setRevision((n) => n + 1);
  useEffect(() => {
    const current = ++epoch.current;
    setList(null);
    setDetail(null);
    setFeedback(null);
    setFavorites(null);
    setRecommendation(null);
    setMessage("");
    setBusy(false);
    if (!csrf) {
      setBusy(false);
      setLoading(false);
      requestKey.current = null;
      return;
    }
    setLoading(true);
    let path: string;
    let promise: Promise<void>;
    if (userId) {
      promise = userAdminRequest(`users/${encodeURIComponent(userId)}`, "AdminUserDetail").then(
        async (data) => {
          if (current !== epoch.current) return;
          setDetail(data);
          if (tab === "feedback") {
            const rows = await userAdminRequest(
              `user-feedback?userId=${encodeURIComponent(userId)}&offset=${offset}`,
              "UserFeedbackList",
            );
            if (current === epoch.current) setFeedback(rows);
          }
          if (tab === "recommendations") {
            const rows = await userAdminRequest(
              `users/${encodeURIComponent(userId)}/favorites?offset=${offset}`,
              "OutfitFavoriteList",
            );
            if (current === epoch.current) setFavorites(rows);
          }
        },
      );
    } else if (mode === "feedback") {
      path = `user-feedback?offset=${offset}${feedbackStatus ? "&status=" + feedbackStatus : ""}`;
      promise = userAdminRequest(path, "UserFeedbackList").then((data) => {
        if (current === epoch.current) setFeedback(data);
      });
    } else {
      const params = new URLSearchParams({ offset: String(offset) });
      if (search) params.set("q", search);
      if (status) params.set("status", status);
      if (audience) params.set("audience", audience);
      if (pending) params.set("deletionRequested", "true");
      promise = userAdminRequest("users?" + params, "AdminUserList").then((data) => {
        if (current === epoch.current) setList(data);
      });
    }
    void promise
      .catch((e) => {
        if (current === epoch.current) setMessage(e instanceof Error ? e.message : "读取失败");
      })
      .finally(() => {
        if (current === epoch.current) setLoading(false);
      });
    return () => {
      epoch.current++;
    };
  }, [
    csrf,
    userId,
    tab,
    mode,
    offset,
    search,
    status,
    audience,
    pending,
    feedbackStatus,
    revision,
  ]);
  useEffect(() => {
    setOffset(0);
    setMessage("");
    requestKey.current = null;
  }, [tab, mode, userId]);
  useEffect(() => {
    setAction("revoke_sessions");
    setReason("");
    setConfirm("");
  }, [userId]);
  const loadRecommendation = useCallback(async () => {
    if (!userId || !date || !csrf) return;
    const current = epoch.current;
    const request = ++recommendationEpoch.current;
    setRecommendation(null);
    setMessage("");
    try {
      const result = await userAdminRequest(
        `users/${encodeURIComponent(userId)}/recommendations/${encodeURIComponent(date)}`,
        "UserRecommendation",
      );
      if (current === epoch.current && request === recommendationEpoch.current)
        setRecommendation(result);
    } catch (e) {
      if (current === epoch.current && request === recommendationEpoch.current)
        setMessage(e instanceof Error ? e.message : "读取失败");
    }
  }, [userId, date, csrf]);
  async function saveFeedback(
    item: S["UserFeedback"],
    next: S["UserFeedback"]["status"],
    note: string,
  ) {
    if (busy || !csrf) return;
    setBusy(true);
    setMessage("");
    const current = epoch.current;
    const body = { revision: item.revision, status: next, handlingNote: note };
    try {
      await userAdminRequest(
        `user-feedback/${encodeURIComponent(item.id)}`,
        "UserFeedback",
        body,
        csrf,
        keyFor({ id: item.id, ...body }),
      );
      if (current === epoch.current) {
        requestKey.current = null;
        refresh();
      }
    } catch (e) {
      if (current === epoch.current) setMessage(e instanceof Error ? e.message : "保存失败");
    } finally {
      if (current === epoch.current) setBusy(false);
    }
  }
  async function accountAction() {
    if (!detail || busy || !csrf || !reason.trim()) return;
    setBusy(true);
    setMessage("");
    const current = epoch.current;
    const body = { revision: detail.profile.revision, action, reason };
    try {
      const result = await userAdminRequest(
        `users/${detail.profile.id}/actions`,
        "AdminUserDetail",
        body,
        csrf,
        keyFor(body),
      );
      if (current === epoch.current) {
        setDetail(result);
        setReason("");
        setConfirm("");
        setAction("revoke_sessions");
        requestKey.current = null;
        setMessage("操作已完成。");
      }
    } catch (e) {
      if (current === epoch.current) setMessage(e instanceof Error ? e.message : "操作失败");
    } finally {
      if (current === epoch.current) setBusy(false);
    }
  }
  if (!csrf)
    return (
      <section className="users-screen">
        <h1>用户管理</h1>
        <p>请登录后台后查看用户资料。</p>
        <Link href="/admin/login">前往登录</Link>
      </section>
    );
  const profile = detail?.profile;
  return (
    <main className="users-screen">
      <header className="users-heading">
        <div>
          <p className="users-kicker">用户与穿搭</p>
          <h1>{userId ? "用户详情" : "用户管理"}</h1>
          <p>了解偏好，查看实际推荐，处理使用问题。</p>
        </div>
        {userId ? (
          <Link href="/admin/users">← 返回用户列表</Link>
        ) : (
          <div className="users-tabs">
            <button aria-pressed={mode === "users"} onClick={() => setMode("users")}>
              用户列表
            </button>
            <button aria-pressed={mode === "feedback"} onClick={() => setMode("feedback")}>
              用户反馈
            </button>
          </div>
        )}
      </header>
      {message ? (
        <p role="status" className="users-alert">
          {message}
          <button type="button" onClick={refresh} disabled={busy}>
            重新读取
          </button>
        </p>
      ) : null}
      {loading ? <p role="status">正在读取…</p> : null}
      {!userId && mode === "users" ? (
        <>
          <div className="users-stats">
            {list &&
              [
                ["累计账号", list.summary.totalUsers],
                ["近7日新增", list.summary.newUsersSevenDays],
                ["近7日登录人数", list.summary.loggedInSevenDays],
                ["待处理注销", list.summary.pendingDeletions],
              ].map(([label, value]) => (
                <div key={label}>
                  <span>{label}</span>
                  <strong>{value}</strong>
                </div>
              ))}
          </div>
          <form
            className="users-filters"
            onSubmit={(e) => {
              e.preventDefault();
              setSearch(q.trim());
              setOffset(0);
            }}
          >
            <label>
              搜索用户
              <input
                value={q}
                onChange={(e) => setQ(e.target.value)}
                placeholder="昵称或用户编号"
                maxLength={80}
              />
            </label>
            <label>
              账号状态
              <select
                value={status}
                onChange={(e) => {
                  setStatus(e.target.value);
                  setOffset(0);
                }}
              >
                <option value="">全部</option>
                {Object.entries(statusLabel).map(([v, l]) => (
                  <option key={v} value={v}>
                    {l}
                  </option>
                ))}
              </select>
            </label>
            <label>
              穿搭偏好
              <select
                value={audience}
                onChange={(e) => {
                  setAudience(e.target.value);
                  setOffset(0);
                }}
              >
                <option value="">全部偏好</option>
                {Object.entries(audienceLabel).map(([v, l]) => (
                  <option key={v} value={v}>
                    {l}
                  </option>
                ))}
              </select>
            </label>
            <label className="users-check">
              <input
                type="checkbox"
                checked={pending}
                onChange={(e) => {
                  setPending(e.target.checked);
                  setOffset(0);
                }}
              />
              只看注销申请
            </label>
            <button className="users-primary">搜索</button>
          </form>
          <div className="users-table">
            <div className="users-table-head">
              <span>用户</span>
              <span>偏好与状态</span>
              <span>收藏 / 反馈</span>
              <span>最近登录</span>
            </div>
            {list?.items.map((u) => (
              <Link className="users-table-row" key={u.id} href={`/admin/users/${u.id}`}>
                <div>
                  <strong>{u.nickname || "微信用户"}</strong>
                  <small>{u.id}</small>
                </div>
                <div>
                  <span>{audienceLabel[u.preferences.audience]}</span>
                  <small>
                    {statusLabel[u.status]}
                    {u.deletionRequestedAt ? " · 申请注销" : ""}
                  </small>
                </div>
                <div>
                  {u.favoriteCount} / {u.feedbackCount}
                </div>
                <div>{time(u.lastLoginAt)}</div>
              </Link>
            ))}
            {list?.items.length === 0 ? <p className="users-empty">没有符合条件的用户</p> : null}
          </div>
          <div className="users-pages">
            <button
              disabled={!offset || loading}
              onClick={() => setOffset((n) => Math.max(0, n - 20))}
            >
              上一页
            </button>
            <span>共{list?.total ?? 0}位用户</span>
            <button
              disabled={list?.nextOffset == null || loading}
              onClick={() => setOffset(list?.nextOffset ?? 0)}
            >
              下一页
            </button>
          </div>
        </>
      ) : null}
      {!userId && mode === "feedback" ? (
        <>
          <label>
            处理状态
            <select
              value={feedbackStatus}
              onChange={(e) => {
                setFeedbackStatus(e.target.value);
                setOffset(0);
              }}
            >
              <option value="">全部状态</option>
              {Object.entries(feedbackLabel).map(([v, l]) => (
                <option key={v} value={v}>
                  {l}
                </option>
              ))}
            </select>
          </label>
          <UserFeedbackRows page={feedback} onSave={saveFeedback} busy={busy} />
          <div className="users-pages">
            <button disabled={!offset} onClick={() => setOffset((n) => Math.max(0, n - 20))}>
              上一页
            </button>
            <button
              disabled={feedback?.nextOffset == null}
              onClick={() => setOffset(feedback?.nextOffset ?? 0)}
            >
              下一页
            </button>
          </div>
        </>
      ) : null}
      {profile ? (
        <>
          <section className="users-identity">
            {profile.avatarDataUrl ? (
              <img src={profile.avatarDataUrl} alt="用户头像" width={64} height={64} />
            ) : (
              <span className="users-avatar">五</span>
            )}
            <div>
              <h2>{profile.nickname || "微信用户"}</h2>
              <small>{profile.id}</small>
              <p>
                {statusLabel[profile.status]} · {audienceLabel[profile.preferences.audience]} ·{" "}
                {detail.favoriteCount}套收藏
              </p>
            </div>
          </section>
          <div className="users-tabs" role="tablist" aria-label="用户详情">
            {(
              [
                ["profile", "资料与偏好"],
                ["recommendations", "推荐与收藏"],
                ["feedback", "反馈与记录"],
              ] as const
            ).map(([v, l]) => (
              <button key={v} role="tab" aria-selected={tab === v} onClick={() => setTab(v)}>
                {l}
              </button>
            ))}
          </div>
          {tab === "profile" ? (
            <>
              <section className="users-panel">
                <h2>资料与偏好</h2>
                <dl>
                  <dt>想看的穿搭</dt>
                  <dd>{audienceLabel[profile.preferences.audience]}</dd>
                  <dt>优先场景</dt>
                  <dd>
                    {profile.preferences.scenes
                      .map((s) => (s === "commute" ? "通勤" : "休闲"))
                      .join("、") || "不限"}
                  </dd>
                  <dt>首次登录</dt>
                  <dd>{time(profile.createdAt)}</dd>
                  <dt>最近登录</dt>
                  <dd>{time(profile.lastLoginAt)}</dd>
                  <dt>注销申请</dt>
                  <dd>{profile.deletionRequestedAt ? time(profile.deletionRequestedAt) : "无"}</dd>
                </dl>
                <p className="users-note">资料和偏好由用户自行编辑，后台可以查看实际推荐结果。</p>
              </section>
              {profile.status !== "closed" ? (
                <section className="users-panel">
                  <h2>账号维护</h2>
                  <form
                    onSubmit={(e) => {
                      e.preventDefault();
                      void accountAction();
                    }}
                  >
                    <label>
                      操作
                      <select
                        value={action}
                        onChange={(e) => {
                          setAction(e.target.value as typeof action);
                          setConfirm("");
                        }}
                      >
                        {Object.entries(actionLabel)
                          .filter(([v]) => v !== "complete_deletion" || profile.deletionRequestedAt)
                          .filter(([v]) => v !== "restore" || profile.status === "suspended")
                          .filter(([v]) => v !== "suspend" || profile.status === "active")
                          .map(([v, l]) => (
                            <option key={v} value={v}>
                              {l}
                            </option>
                          ))}
                      </select>
                    </label>
                    <label>
                      处理原因
                      <textarea
                        value={reason}
                        onChange={(e) => setReason(e.target.value)}
                        maxLength={500}
                        required
                      />
                    </label>
                    {action === "complete_deletion" ? (
                      <label>
                        注销会清除资料、收藏和关联反馈。输入用户编号末8位“{profile.id.slice(-8)}
                        ”确认
                        <input value={confirm} onChange={(e) => setConfirm(e.target.value)} />
                      </label>
                    ) : (
                      <p className="users-note">
                        操作后全部登录会话将退出。恢复账号后用户需要重新登录。
                      </p>
                    )}
                    <button
                      className="users-primary"
                      disabled={
                        busy ||
                        !reason.trim() ||
                        (action === "complete_deletion" && confirm !== profile.id.slice(-8))
                      }
                    >
                      确认{actionLabel[action]}
                    </button>
                  </form>
                </section>
              ) : null}
            </>
          ) : null}
          {tab === "recommendations" ? (
            <>
              <section className="users-panel">
                <h2>查看用户会看到的穿搭</h2>
                <form
                  className="users-row"
                  onSubmit={(e) => {
                    e.preventDefault();
                    void loadRecommendation();
                  }}
                >
                  <label>
                    展示日期
                    <input
                      type="date"
                      value={date}
                      onChange={(e) => {
                        setDate(e.target.value);
                        recommendationEpoch.current++;
                        setRecommendation(null);
                      }}
                      required
                    />
                  </label>
                  <button className="users-primary" disabled={!date}>
                    查看推荐
                  </button>
                </form>
                {recommendation ? (
                  <>
                    <p role="status">{recommendation.message}</p>
                    <div className="users-outfits">
                      {recommendation.looks.map((l) => (
                        <article key={l.lookId}>
                          <img src={l.coverImage.url} alt={l.coverImage.altText} />
                          <strong>{l.title}</strong>
                          <small>{l.coverImage.aiDisclosure}</small>
                        </article>
                      ))}
                    </div>
                    <p className="users-note">
                      {recommendation.availableCount}/3套 ·{" "}
                      {recommendation.contentVersion ?? "无可用版本"}
                    </p>
                    {recommendation.excluded.map((x) => (
                      <p key={x.lookId}>
                        {x.lookId}：{x.reason}
                      </p>
                    ))}
                    <Link href={`/admin/calendar/${date}`}>去当天内容修正 →</Link>
                  </>
                ) : (
                  <p className="users-note">与用户端使用同一筛选规则；只显示仍可安全查看的内容。</p>
                )}
              </section>
              <section className="users-panel">
                <h2>用户收藏 · {favorites?.total ?? 0}套</h2>
                <div className="users-outfits">
                  {favorites?.items.map((f) => (
                    <article key={f.fortuneDate + f.lookId}>
                      {f.preview ? (
                        <>
                          <img src={f.preview.imageUrl} alt={f.preview.title} />
                          <strong>{f.preview.title}</strong>
                          <small>{f.preview.aiLabel}</small>
                        </>
                      ) : (
                        <strong>已更新或暂不可用</strong>
                      )}
                      <Link href={`/admin/calendar/${f.fortuneDate}`}>{f.fortuneDate}</Link>
                    </article>
                  ))}
                </div>
                {favorites?.items.length === 0 ? <p>暂无收藏</p> : null}
                <div className="users-pages">
                  <button disabled={!offset} onClick={() => setOffset((n) => Math.max(0, n - 20))}>
                    上一页
                  </button>
                  <button
                    disabled={favorites?.nextOffset == null}
                    onClick={() => setOffset(favorites?.nextOffset ?? 0)}
                  >
                    下一页
                  </button>
                </div>
              </section>
            </>
          ) : null}
          {tab === "feedback" ? (
            <>
              <UserFeedbackRows page={feedback} onSave={saveFeedback} busy={busy} />
              <div className="users-pages">
                <button disabled={!offset} onClick={() => setOffset((n) => Math.max(0, n - 20))}>
                  上一页
                </button>
                <button
                  disabled={feedback?.nextOffset == null}
                  onClick={() => setOffset(feedback?.nextOffset ?? 0)}
                >
                  下一页
                </button>
              </div>
              <section className="users-panel">
                <h2>近期操作记录</h2>
                {detail.events.map((e) => (
                  <div className="users-event" key={e.id}>
                    <strong>
                      {actionLabel[e.action as keyof typeof actionLabel] ??
                        {
                          profile_updated: "更新资料与偏好",
                          request_deletion: "申请注销",
                          cancel_deletion: "取消注销",
                          feedback_created: "提交反馈",
                          feedback_handled: "处理反馈",
                        }[e.action] ??
                        e.action}
                    </strong>
                    <span>
                      {e.actorKind === "admin" ? "管理员" : "用户"} · {time(e.occurredAt)}
                    </span>
                    <p>{e.reason}</p>
                  </div>
                ))}
                {detail.events.length === 0 ? <p>暂无操作记录</p> : null}
              </section>
            </>
          ) : null}
        </>
      ) : null}
    </main>
  );
}
