import { randomUUID } from "node:crypto";

import { Pool } from "pg";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";

import { PostgresWechatAuthStore } from "./postgres-wechat-auth.store";
import { hashWechatCredential, WechatAuthService } from "./wechat-auth.service";
import { FakeWechatExchange, MutableWechatClock } from "./wechat-auth.test-support";
import type { CreateWechatSessionInput } from "./wechat-auth.store";

// Only enable against an explicitly disposable database after applying the normal migrations.
const databaseUrl = process.env.FIVE_WECHAT_AUTH_TEST_DATABASE_URL;
const describeDatabase = databaseUrl === undefined ? describe.skip : describe;

describeDatabase("Postgres WeChat user sessions", () => {
  let pool: Pool;
  let store: PostgresWechatAuthStore;
  let appId: string;
  const now = new Date("2026-09-11T08:00:00.000Z");
  const expiresAt = new Date("2026-09-18T08:00:00.000Z");
  const input = (suffix: string, openId = "private-openid"): CreateWechatSessionInput => ({
    appId,
    openId,
    userId: randomUUID(),
    tokenHash: hashWechatCredential(suffix),
    createdAt: now,
    expiresAt,
  });
  beforeAll(() => {
    pool = new Pool({ connectionString: databaseUrl, max: 4 });
    store = new PostgresWechatAuthStore(pool);
  });
  beforeEach(() => {
    appId = `wx-integration-${randomUUID()}`;
  });
  afterEach(async () => {
    await pool.query("DELETE FROM wechat_users WHERE app_id IN ($1, $2)", [
      appId,
      `${appId}-other`,
    ]);
    await pool.query("DELETE FROM wechat_login_code_claims WHERE app_id IN ($1, $2)", [
      appId,
      `${appId}-other`,
    ]);
  });
  afterAll(async () => {
    await pool.end();
  });

  it("atomically claims a one-time code once across concurrent requests", async () => {
    const codeHash = hashWechatCredential("one-code");
    const claims = await Promise.all(
      Array.from({ length: 4 }, () => store.claimLoginCode(appId, codeHash, now, expiresAt)),
    );
    expect(claims.filter(Boolean)).toHaveLength(1);
    expect(await store.claimLoginCode(`${appId}-other`, codeHash, now, expiresAt)).toBe(true);
  });

  it("maps concurrent same-app identities to one user, with independent durable hashed sessions", async () => {
    const a = input("token-a");
    const b = input("token-b");
    const [first, second] = await Promise.all([store.createSession(a), store.createSession(b)]);
    if (!first || !second) throw new Error("Active accounts must receive sessions");
    expect(first.userId).toBe(second.userId);
    const users = await pool.query("SELECT user_id FROM wechat_users WHERE app_id = $1", [appId]);
    expect(users.rows).toHaveLength(1);
    const reconnectedStore = new PostgresWechatAuthStore(pool);
    expect(await reconnectedStore.findSession(a.tokenHash, now)).toEqual(first);
    expect(await reconnectedStore.findSession(b.tokenHash, now)).toEqual(second);
    expect(await reconnectedStore.findSession(a.tokenHash, expiresAt)).toBeNull();
    await reconnectedStore.revokeSession(a.tokenHash, now);
    await reconnectedStore.revokeSession(a.tokenHash, now);
    expect(await reconnectedStore.findSession(a.tokenHash, now)).toBeNull();
    expect(await reconnectedStore.findSession(b.tokenHash, now)).toEqual(second);
    await reconnectedStore.revokeSession(hashWechatCredential("unknown"), now);
    const other = await store.createSession({ ...input("other-app"), appId: `${appId}-other` });
    if (!other) throw new Error("Active account must receive a session");
    expect(other.userId).not.toBe(first.userId);
    const columns = await pool.query<{ column_name: string }>(
      `SELECT column_name FROM information_schema.columns
       WHERE table_schema = current_schema() AND table_name IN ('wechat_user_sessions', 'wechat_users', 'wechat_login_code_claims')`,
    );
    const names = columns.rows.map((row) => row.column_name);
    for (const forbidden of [
      "session_key",
      "union_id",
      "access_token",
      "code",
      "app_secret",
      "role",
      "admin_id",
    ])
      expect(names).not.toContain(forbidden);
  });

  it("rolls back a new identity when session persistence fails", async () => {
    const first = input("same-token");
    await store.createSession(first);
    await expect(store.createSession({ ...input("same-token", "other-openid") })).rejects.toThrow();
    const users = await pool.query("SELECT open_id FROM wechat_users WHERE app_id = $1", [appId]);
    expect(users.rows).toEqual([{ open_id: "private-openid" }]);
  });

  it("cleans a bounded batch of expired code claims even when login fails", async () => {
    const oldStart = new Date(now.getTime() - 20 * 60_000);
    const oldEnd = new Date(now.getTime() - 10 * 60_000);
    await pool.query(
      `INSERT INTO wechat_login_code_claims(app_id, code_hash, claimed_at, expires_at)
       SELECT $1, lpad(to_hex(number), 64, '0'), $2, $3 FROM generate_series(1, 129) number`,
      [appId, oldStart, oldEnd],
    );
    const exchange = new FakeWechatExchange();
    exchange.appId = appId;
    const service = new WechatAuthService(exchange, store, new MutableWechatClock());
    expect(await service.login("invalid")).toEqual({
      kind: "failure",
      code: "AUTHENTICATION_FAILED",
    });
    const rows = await pool.query<{ expired: boolean; lifetime: number }>(
      `SELECT expires_at <= $2 AS expired, EXTRACT(EPOCH FROM expires_at - claimed_at)::integer AS lifetime
       FROM wechat_login_code_claims WHERE app_id = $1`,
      [appId, now],
    );
    expect(rows.rows.filter((row) => row.expired)).toHaveLength(1);
    expect(rows.rows.filter((row) => !row.expired)).toEqual([{ expired: false, lifetime: 600 }]);
  });
});
