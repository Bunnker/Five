import { createHash, randomUUID } from "node:crypto";
import type { Pool, PoolClient } from "pg";
import type { components } from "@five/api-contract";
import { OUTFIT_PREFERENCE_CONFIRMATION_VERSION } from "@five/api-contract/user-account";

type Schema = components["schemas"];
export type UserProfile = Schema["UserProfile"];
export type UserFailure =
  | "USER_NOT_FOUND"
  | "USER_ACCOUNT_RESTRICTED"
  | "USER_REVISION_CONFLICT"
  | "USER_OPERATION_CONFLICT"
  | "USER_PREFERENCE_UNAVAILABLE"
  | "INVALID_ARGUMENT"
  | "RATE_LIMITED";
export type UserResult<T> = { ok: true; value: T } | { ok: false; code: UserFailure };
export const failure = (code: UserFailure): UserResult<never> => ({ ok: false, code });
export const success = <T>(value: T): UserResult<T> => ({ ok: true, value });
function canonicalInput(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(canonicalInput);
  if (value === null || typeof value !== "object") return value;
  return Object.fromEntries(
    Object.entries(value)
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([key, item]) => [key, canonicalInput(item)]),
  );
}
export type UserWriteContext = {
  actorId: string;
  actorKind: "user" | "admin";
  key: string;
  now: string;
  requestId: string;
};
export type UserFilter = {
  offset: number;
  q?: string;
  status?: Schema["UserAccountStatus"];
  audience?: Schema["UserAudience"];
  deletionRequested?: boolean;
};
const userFields = `user_id::text AS id,nickname,CASE WHEN avatar_jpeg IS NULL THEN NULL ELSE 'data:image/jpeg;base64,' || replace(encode(avatar_jpeg,'base64'), E'\\n','') END AS "avatarDataUrl",preferences,account_status AS status,account_revision AS revision,created_at AS "createdAt",last_login_at AS "lastLoginAt",deletion_requested_at AS "deletionRequestedAt"`;
type UserRow = Omit<UserProfile, "createdAt" | "lastLoginAt" | "deletionRequestedAt"> & {
  createdAt: Date;
  lastLoginAt: Date;
  deletionRequestedAt: Date | null;
};
const profile = (r: UserRow): UserProfile => ({
  ...r,
  createdAt: r.createdAt.toISOString(),
  lastLoginAt: r.lastLoginAt.toISOString(),
  deletionRequestedAt: r.deletionRequestedAt?.toISOString() ?? null,
});
function adminProfile(p: UserProfile): UserProfile {
  // Older admin clients validate the exact preference shape.
  const { audience, scenes } = p.preferences;
  return { ...p, preferences: { audience, scenes } };
}
const feedbackFields = `feedback_id AS id,user_id::text AS "userId",category,message,fortune_date::text AS "fortuneDate",content_version AS "contentVersion",look_id AS "lookId",status,handling_note AS "handlingNote",revision,created_at AS "createdAt",updated_at AS "updatedAt"`;
type FeedbackRow = Omit<Schema["UserFeedback"], "createdAt" | "updatedAt"> & {
  createdAt: Date;
  updatedAt: Date;
};
const feedback = (r: FeedbackRow): Schema["UserFeedback"] => ({
  ...r,
  createdAt: r.createdAt.toISOString(),
  updatedAt: r.updatedAt.toISOString(),
});

export class UserOperationsStore {
  constructor(private readonly pool: Pool) {}
  async get(userId: string, db: Pool | PoolClient = this.pool): Promise<UserProfile | null> {
    const row = (
      await db.query<UserRow>(`SELECT ${userFields} FROM wechat_users WHERE user_id=$1`, [userId])
    ).rows[0];
    return row ? profile(row) : null;
  }
  async list(filter: UserFilter, now: string): Promise<Schema["AdminUserList"]> {
    const params = [
      filter.q ?? "",
      filter.status ?? null,
      filter.audience ?? null,
      filter.deletionRequested ?? false,
      filter.offset,
    ];
    const where = `($1='' OR nickname ILIKE '%'||$1||'%' OR user_id::text LIKE $1||'%') AND ($2::text IS NULL OR account_status=$2) AND ($3::text IS NULL OR preferences->>'audience'=$3) AND (NOT $4 OR deletion_requested_at IS NOT NULL)`;
    const result = await this.pool.query<
      UserRow & { favoriteCount: number; feedbackCount: number }
    >(
      `SELECT ${userFields},(SELECT count(*)::int FROM outfit_favorites f WHERE f.user_id=wechat_users.user_id) AS "favoriteCount",(SELECT count(*)::int FROM feedback_reports f WHERE f.user_id=wechat_users.user_id) AS "feedbackCount" FROM wechat_users WHERE ${where} ORDER BY created_at DESC,user_id LIMIT 20 OFFSET $5`,
      params,
    );
    const count = await this.pool.query<{ total: number }>(
      `SELECT count(*)::int total FROM wechat_users WHERE ${where}`,
      params.slice(0, 4),
    );
    const summary = (
      await this.pool.query<Schema["AdminUserList"]["summary"]>(
        `SELECT count(*)::int AS "totalUsers",count(*) FILTER(WHERE created_at >= $1::timestamptz - interval '7 days')::int AS "newUsersSevenDays", count(*) FILTER(WHERE last_login_at >= $1::timestamptz - interval '7 days' AND account_status<>'closed')::int AS "loggedInSevenDays",count(*) FILTER(WHERE deletion_requested_at IS NOT NULL AND account_status<>'closed')::int AS "pendingDeletions" FROM wechat_users`,
        [now],
      )
    ).rows[0]!;
    const items = result.rows.map((r) => {
      const { avatarDataUrl: _avatar, ...item } = adminProfile(profile(r));
      void _avatar;
      return { ...item, favoriteCount: r.favoriteCount, feedbackCount: r.feedbackCount };
    });
    const total = count.rows[0]!.total;
    return {
      items,
      total,
      nextOffset: filter.offset + items.length < total ? filter.offset + items.length : null,
      summary,
    };
  }
  async detail(userId: string): Promise<Schema["AdminUserDetail"] | null> {
    const p = await this.get(userId);
    if (!p) return null;
    const counts = (
      await this.pool.query<{ favoriteCount: number; feedbackCount: number }>(
        `SELECT (SELECT count(*)::int FROM outfit_favorites WHERE user_id=$1) AS "favoriteCount",(SELECT count(*)::int FROM feedback_reports WHERE user_id=$1) AS "feedbackCount"`,
        [userId],
      )
    ).rows[0]!;
    const events = (
      await this.pool.query<Schema["AdminUserEvent"] & { occurredAt: Date }>(
        `SELECT event_id::text AS id,action,actor_kind AS "actorKind",reason,occurred_at AS "occurredAt" FROM user_operation_events WHERE user_id=$1 ORDER BY occurred_at DESC,event_id LIMIT 50`,
        [userId],
      )
    ).rows.map((e) => ({ ...e, occurredAt: e.occurredAt.toISOString() }));
    return { profile: adminProfile(p), ...counts, events };
  }
  private async write<T>(
    userId: string,
    action: string,
    input: unknown,
    expectedRevision: number | null,
    context: UserWriteContext,
    work: (db: PoolClient, current: UserProfile) => Promise<UserResult<T>>,
    reason: string,
  ): Promise<UserResult<T>> {
    const db = await this.pool.connect();
    const actor = `${context.actorKind}:${context.actorId}`;
    const hash = createHash("sha256")
      .update(JSON.stringify({ userId, action, input: canonicalInput(input) }))
      .digest("hex");
    try {
      await db.query("BEGIN");
      await db.query("SELECT pg_advisory_xact_lock(hashtext($1),hashtext($2))", [
        actor,
        context.key,
      ]);
      await db.query("SELECT user_id FROM wechat_users WHERE user_id=$1 FOR UPDATE", [userId]);
      const prior = (
        await db.query<{ request_hash: string; result: UserResult<T> }>(
          `SELECT request_hash,result FROM user_operation_receipts WHERE actor_id=$1 AND idempotency_key=$2`,
          [actor, context.key],
        )
      ).rows[0];
      if (prior) {
        await db.query("COMMIT");
        return prior.request_hash === hash ? prior.result : failure("USER_OPERATION_CONFLICT");
      }
      const current = await this.get(userId, db);
      if (!current) {
        await db.query("ROLLBACK");
        return failure("USER_NOT_FOUND");
      }
      if (context.actorKind === "user" && current.status !== "active") {
        await db.query("ROLLBACK");
        return failure("USER_ACCOUNT_RESTRICTED");
      }
      if (expectedRevision !== null && current.revision !== expectedRevision) {
        await db.query("ROLLBACK");
        return failure("USER_REVISION_CONFLICT");
      }
      const result = await work(db, current);
      if (!result.ok) {
        await db.query("ROLLBACK");
        return result;
      }
      const updated = await this.get(userId, db);
      await db.query(
        `INSERT INTO user_operation_events(event_id,user_id,actor_kind,actor_id,action,reason,before_revision,after_revision,occurred_at) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9)`,
        [
          randomUUID(),
          userId,
          context.actorKind,
          context.actorId,
          action,
          reason,
          current.revision,
          updated?.revision ?? current.revision,
          context.now,
        ],
      );
      await db.query(
        `INSERT INTO user_operation_receipts(actor_id,idempotency_key,user_id,request_hash,result,created_at) VALUES($1,$2,$3,$4,$5::jsonb,$6)`,
        [actor, context.key, userId, hash, JSON.stringify(result), context.now],
      );
      await db.query("COMMIT");
      return result;
    } catch (error) {
      await db.query("ROLLBACK");
      throw error;
    } finally {
      db.release();
    }
  }
  updateProfile(
    id: string,
    input: Schema["UserProfileUpdate"],
    avatar: Buffer | null | undefined,
    c: UserWriteContext,
  ) {
    return this.write(
      id,
      "profile_updated",
      input,
      input.revision,
      c,
      async (db, current) => {
        const preferences = input.preferences ?? current.preferences;
        const submittedVersion = input.preferences?.audienceConfirmationVersion;
        if (
          submittedVersion !== undefined &&
          (submittedVersion !== OUTFIT_PREFERENCE_CONFIRMATION_VERSION ||
            preferences.audience === "all")
        )
          return failure("INVALID_ARGUMENT");
        if (preferences.audience === "all" && current.preferences.audience !== "all")
          return failure("USER_PREFERENCE_UNAVAILABLE");
        const previousVersion = current.preferences.audienceConfirmationVersion;
        const audienceConfirmationVersion =
          submittedVersion === undefined
            ? previousVersion
            : Math.max(submittedVersion, previousVersion ?? 0);
        await db.query(
          `UPDATE wechat_users SET nickname=$2,preferences=$3::jsonb,avatar_jpeg=CASE WHEN $4 THEN $5 ELSE avatar_jpeg END,account_revision=account_revision+1 WHERE user_id=$1`,
          [
            id,
            input.nickname.trim(),
            JSON.stringify({ ...preferences, audienceConfirmationVersion }),
            avatar !== undefined,
            avatar ?? null,
          ],
        );
        return success((await this.get(id, db))!);
      },
      "本人更新资料与穿搭偏好",
    );
  }
  accountRequest(id: string, input: Schema["UserAccountRequest"], c: UserWriteContext) {
    return this.write(
      id,
      input.action,
      input,
      input.revision,
      c,
      async (db) => {
        await db.query(
          `UPDATE wechat_users SET deletion_requested_at=$2,account_revision=account_revision+1 WHERE user_id=$1`,
          [id, input.action === "request_deletion" ? c.now : null],
        );
        return success((await this.get(id, db))!);
      },
      input.reason,
    );
  }
  adminAction(id: string, input: Schema["AdminUserAction"], c: UserWriteContext) {
    return this.write(
      id,
      input.action,
      input,
      input.revision,
      c,
      async (db, current) => {
        if (
          current.status === "closed" ||
          (input.action === "complete_deletion" && !current.deletionRequestedAt)
        )
          return failure("USER_OPERATION_CONFLICT");
        if (
          (input.action === "restore" && current.status !== "suspended") ||
          (input.action === "suspend" && current.status !== "active")
        )
          return failure("USER_OPERATION_CONFLICT");
        if (input.action === "complete_deletion") {
          await db.query("DELETE FROM outfit_favorites WHERE user_id=$1", [id]);
          await db.query("DELETE FROM feedback_reports WHERE user_id=$1", [id]);
          await db.query("DELETE FROM user_operation_receipts WHERE user_id=$1", [id]);
          await db.query(
            `UPDATE user_operation_events SET reason='账号注销后已清除原备注',actor_id=CASE WHEN actor_kind='user' THEN 'closed-user' ELSE actor_id END WHERE user_id=$1`,
            [id],
          );
          await db.query(
            `UPDATE wechat_users SET nickname='',avatar_jpeg=NULL,preferences='{"audience":"all","scenes":[]}',account_status='closed',open_id='closed:'||user_id::text,deletion_requested_at=NULL,account_revision=account_revision+1 WHERE user_id=$1`,
            [id],
          );
        } else
          await db.query(
            `UPDATE wechat_users SET account_status=$2,account_revision=account_revision+1 WHERE user_id=$1`,
            [
              id,
              input.action === "suspend"
                ? "suspended"
                : input.action === "restore"
                  ? "active"
                  : current.status,
            ],
          );
        await db.query(
          "UPDATE wechat_user_sessions SET revoked_at=$2 WHERE user_id=$1 AND revoked_at IS NULL",
          [id, c.now],
        );
        return success((await this.get(id, db))!);
      },
      input.reason,
    );
  }
  async feedbackList(
    offset: number,
    userId?: string,
    status?: Schema["UserFeedback"]["status"],
  ): Promise<Schema["UserFeedbackList"]> {
    const args = [userId ?? null, status ?? null];
    const where = `user_id IS NOT NULL AND ($1::uuid IS NULL OR user_id=$1) AND ($2::text IS NULL OR status=$2)`;
    const rows = (
      await this.pool.query<FeedbackRow>(
        `SELECT ${feedbackFields} FROM feedback_reports WHERE ${where} ORDER BY created_at DESC,feedback_id LIMIT 20 OFFSET $3`,
        [...args, offset],
      )
    ).rows;
    const total = (
      await this.pool.query<{ total: number }>(
        `SELECT count(*)::int total FROM feedback_reports WHERE ${where}`,
        args,
      )
    ).rows[0]!.total;
    return {
      items: rows.map(feedback),
      total,
      nextOffset: offset + rows.length < total ? offset + rows.length : null,
    };
  }
  async feedbackUser(feedbackId: string) {
    return (
      await this.pool.query<{ user_id: string | null }>(
        `SELECT user_id::text user_id FROM feedback_reports WHERE feedback_id=$1`,
        [feedbackId],
      )
    ).rows[0];
  }
  createFeedback(userId: string, input: Schema["UserFeedbackCreate"], c: UserWriteContext) {
    return this.write(
      userId,
      "feedback_created",
      input,
      null,
      c,
      async (db) => {
        const recent = await db.query<{ count: number }>(
          `SELECT count(*)::int count FROM feedback_reports WHERE user_id=$1 AND created_at >= $2::timestamptz-interval '1 hour'`,
          [userId, c.now],
        );
        if (recent.rows[0]!.count >= 10) return failure("RATE_LIMITED");
        const row = (
          await db.query<FeedbackRow>(
            `INSERT INTO feedback_reports(feedback_id,category,message,fortune_date,content_version,channel_id,contact,request_id,status,created_at,updated_at,user_id,look_id) VALUES($1,$2,$3,$4,$5,'organic',NULL,$6,'received',$7,$7,$8,$9) RETURNING ${feedbackFields}`,
            [
              `feedback-${randomUUID()}`,
              input.category,
              input.message.trim(),
              input.fortuneDate,
              input.contentVersion,
              c.requestId,
              c.now,
              userId,
              input.lookId,
            ],
          )
        ).rows[0]!;
        return success(feedback(row));
      },
      "用户提交反馈",
    );
  }
  updateFeedback(
    userId: string,
    feedbackId: string,
    input: Schema["AdminUserFeedbackUpdate"],
    c: UserWriteContext,
  ) {
    return this.write(
      userId,
      "feedback_handled",
      { feedbackId, ...input },
      null,
      c,
      async (db) => {
        const row = (
          await db.query<FeedbackRow>(
            `UPDATE feedback_reports SET status=$3,handling_note=$4,updated_at=$5,revision=revision+1 WHERE feedback_id=$1 AND user_id=$2 AND revision=$6 RETURNING ${feedbackFields}`,
            [feedbackId, userId, input.status, input.handlingNote.trim(), c.now, input.revision],
          )
        ).rows[0];
        return row ? success(feedback(row)) : failure("USER_REVISION_CONFLICT");
      },
      input.handlingNote,
    );
  }
}
