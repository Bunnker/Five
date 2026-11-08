import type { Pool } from "pg";

import type {
  CreateWechatSessionInput,
  WechatAuthStore,
  WechatSessionRecord,
} from "./wechat-auth.store";

export class PostgresWechatAuthStore implements WechatAuthStore {
  constructor(private readonly pool: Pool) {}

  async claimLoginCode(
    appId: string,
    codeHash: string,
    now: Date,
    expiresAt: Date,
  ): Promise<boolean> {
    // Clean up even when the subsequent code exchange fails; one request does bounded work.
    await this.pool.query(
      `WITH expired AS (
         SELECT app_id, code_hash FROM wechat_login_code_claims
         WHERE expires_at <= $1 ORDER BY expires_at LIMIT 128 FOR UPDATE SKIP LOCKED
       ) DELETE FROM wechat_login_code_claims claim USING expired
       WHERE claim.app_id = expired.app_id AND claim.code_hash = expired.code_hash`,
      [now],
    );
    const result = await this.pool.query(
      `INSERT INTO wechat_login_code_claims (app_id, code_hash, claimed_at, expires_at)
       VALUES ($1, $2, $3, $4)
       ON CONFLICT (app_id, code_hash) DO UPDATE
         SET claimed_at = EXCLUDED.claimed_at, expires_at = EXCLUDED.expires_at
         WHERE wechat_login_code_claims.expires_at <= EXCLUDED.claimed_at
       RETURNING code_hash`,
      [appId, codeHash, now, expiresAt],
    );
    return result.rowCount === 1;
  }

  async createSession(input: CreateWechatSessionInput): Promise<WechatSessionRecord | null> {
    const client = await this.pool.connect();
    try {
      await client.query("BEGIN");
      const user = await client.query<{ user_id: string }>(
        `INSERT INTO wechat_users (user_id, app_id, open_id, created_at, last_login_at)
         VALUES ($1, $2, $3, $4, $4)
         ON CONFLICT (app_id, open_id) DO UPDATE
           SET last_login_at = GREATEST(wechat_users.last_login_at, EXCLUDED.last_login_at)
           WHERE wechat_users.account_status = 'active'
         RETURNING user_id`,
        [input.userId, input.appId, input.openId, input.createdAt],
      );
      const userId = user.rows[0]?.user_id;
      if (userId === undefined) {
        await client.query("COMMIT");
        return null;
      }
      await client.query(
        `INSERT INTO wechat_user_sessions (token_hash, user_id, created_at, expires_at)
         VALUES ($1, $2, $3, $4)`,
        [input.tokenHash, userId, input.createdAt, input.expiresAt],
      );
      await client.query(
        `WITH expired AS (
           SELECT token_hash FROM wechat_user_sessions
           WHERE expires_at <= $1 ORDER BY expires_at LIMIT 128 FOR UPDATE SKIP LOCKED
         ) DELETE FROM wechat_user_sessions session USING expired
         WHERE session.token_hash = expired.token_hash`,
        [input.createdAt],
      );
      await client.query("COMMIT");
      return { userId, expiresAt: input.expiresAt };
    } catch (error) {
      try {
        await client.query("ROLLBACK");
      } catch {
        /* Preserve the initial failure. */
      }
      throw error;
    } finally {
      client.release();
    }
  }

  async findSession(tokenHash: string, now: Date): Promise<WechatSessionRecord | null> {
    const result = await this.pool.query<{ user_id: string; expires_at: Date }>(
      `SELECT s.user_id, s.expires_at FROM wechat_user_sessions s JOIN wechat_users u ON u.user_id=s.user_id
       WHERE s.token_hash = $1 AND s.revoked_at IS NULL AND s.expires_at > $2 AND u.account_status='active'`,
      [tokenHash, now],
    );
    const row = result.rows[0];
    return row ? { userId: row.user_id, expiresAt: row.expires_at } : null;
  }

  async revokeSession(tokenHash: string, now: Date): Promise<void> {
    await this.pool.query(
      "UPDATE wechat_user_sessions SET revoked_at = $2 WHERE token_hash = $1 AND revoked_at IS NULL",
      [tokenHash, now],
    );
  }
}
