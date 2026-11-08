import { randomUUID } from "node:crypto";
import type { Pool } from "pg";
import type { components } from "@five/api-contract";

import type { RequestContextResolver } from "../request-context/request-context-resolver";
import { failure, success, type UserResult } from "./user-operations.store";

type Schema = components["schemas"];
type Db = Pick<Pool, "query">;
export type UserPointKind = Schema["UserPointKind"];
export const USER_POINTS = Symbol("USER_POINTS");

const DAILY_SHARE_LIMIT = 2;
const POINTS: Readonly<Record<UserPointKind, number>> = {
  add_to_mini_program: 5,
  share_friend: 1,
  share_timeline: 1,
};

export class UserPointsService {
  constructor(
    private readonly pool: Pool,
    private readonly context: RequestContextResolver,
  ) {}

  private async snapshot(
    userId: string,
    date: string,
    db: Db = this.pool,
  ): Promise<Schema["UserPoints"] | null> {
    const row = (
      await db.query<{ balance: number }>("SELECT balance FROM user_points WHERE user_id=$1", [
        userId,
      ])
    ).rows[0];
    const daily =
      (
        await db.query<{ earned: number }>(
          `SELECT COALESCE(sum(points),0)::int AS earned
         FROM user_point_events
         WHERE user_id=$1 AND earned_date=$2 AND kind IN ('share_friend','share_timeline')`,
          [userId, date],
        )
      ).rows[0]?.earned ?? 0;
    return {
      balance: row?.balance ?? 0,
      dailyEarned: daily,
      dailyLimit: DAILY_SHARE_LIMIT,
      date,
    };
  }

  async get(userId: string): Promise<UserResult<Schema["UserPoints"]>> {
    const date = this.context.resolve().civilDate;
    const exists = await this.pool.query("SELECT 1 FROM wechat_users WHERE user_id=$1", [userId]);
    if (!exists.rowCount) return failure("USER_NOT_FOUND");
    const value = await this.snapshot(userId, date);
    return value ? success(value) : failure("USER_NOT_FOUND");
  }

  async award(
    userId: string,
    kind: UserPointKind,
    eventKey: string,
  ): Promise<UserResult<Schema["UserPointAward"]>> {
    const request = this.context.resolve();
    const date = request.civilDate;
    const now = request.responseGeneratedAt;
    const db = await this.pool.connect();
    try {
      await db.query("BEGIN");
      const user = (
        await db.query<{ account_status: string }>(
          "SELECT account_status FROM wechat_users WHERE user_id=$1 FOR UPDATE",
          [userId],
        )
      ).rows[0];
      if (!user) {
        await db.query("ROLLBACK");
        return failure("USER_NOT_FOUND");
      }
      if (user.account_status !== "active") {
        await db.query("ROLLBACK");
        return failure("USER_ACCOUNT_RESTRICTED");
      }

      const prior = (
        await db.query<{ points: number }>(
          "SELECT points FROM user_point_events WHERE user_id=$1 AND event_key=$2",
          [userId, eventKey],
        )
      ).rows[0];
      if (prior) {
        const value = await this.snapshot(userId, date, db);
        await db.query("COMMIT");
        return value ? success({ ...value, awarded: 0 }) : failure("USER_NOT_FOUND");
      }

      let awarded = POINTS[kind];
      if (kind === "add_to_mini_program") {
        const completed = await db.query(
          "SELECT 1 FROM user_point_events WHERE user_id=$1 AND kind=$2 LIMIT 1",
          [userId, kind],
        );
        if (completed.rowCount) awarded = 0;
      } else {
        const daily =
          (
            await db.query<{ earned: number }>(
              `SELECT COALESCE(sum(points),0)::int AS earned
             FROM user_point_events
             WHERE user_id=$1 AND earned_date=$2 AND kind IN ('share_friend','share_timeline')`,
              [userId, date],
            )
          ).rows[0]?.earned ?? 0;
        if (daily >= DAILY_SHARE_LIMIT) awarded = 0;
      }

      await db.query(
        `INSERT INTO user_point_events(event_id,user_id,event_key,kind,points,earned_date,created_at)
         VALUES($1,$2,$3,$4,$5,$6,$7)`,
        [randomUUID(), userId, eventKey, kind, awarded, date, now],
      );
      await db.query(
        `INSERT INTO user_points(user_id,balance,updated_at) VALUES($1,$2,$3)
         ON CONFLICT(user_id) DO UPDATE SET balance=user_points.balance+EXCLUDED.balance,updated_at=EXCLUDED.updated_at`,
        [userId, awarded, now],
      );
      const value = await this.snapshot(userId, date, db);
      await db.query("COMMIT");
      return value ? success({ ...value, awarded }) : failure("USER_NOT_FOUND");
    } catch (error) {
      try {
        await db.query("ROLLBACK");
      } catch {
        // Preserve the database failure.
      }
      throw error;
    } finally {
      db.release();
    }
  }
}
