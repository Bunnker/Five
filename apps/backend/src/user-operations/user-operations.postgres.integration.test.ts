import { randomUUID } from "node:crypto";
import { Pool } from "pg";
import sharp from "sharp";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { isContractSchema } from "@five/api-contract/outfit-library";
import {
  isUserResponse,
  OUTFIT_PREFERENCE_CONFIRMATION_VERSION,
} from "@five/api-contract/user-account";
import { PostgresWechatAuthStore } from "../wechat-auth/postgres-wechat-auth.store";
import { hashWechatCredential } from "../wechat-auth/wechat-auth.service";
import { RequestContextResolver } from "../request-context/request-context-resolver";
import { createDemoDailyContent } from "../today/demo-published-content.reader";
import type { DailyContentReader } from "../today/daily-content.controller";
import { UserOperationsStore, type UserWriteContext } from "./user-operations.store";
import { UserOperationsService } from "./user-operations.service";
const url = process.env.FIVE_USER_OPERATIONS_TEST_DATABASE_URL;
(url ? describe : describe.skip)("User operations on PostgreSQL", () => {
  let pool: Pool,
    store: UserOperationsStore,
    service: UserOperationsService,
    auth: PostgresWechatAuthStore,
    user: string,
    other: string;
  let available = true;
  const now = new Date("2026-09-17T02:00:00.000Z"),
    date = "2026-09-17";
  const base = createDemoDailyContent(date);
  if (!base) throw Error("Test fixture unavailable");
  const content = structuredClone(base);
  content.looks = Array.from({ length: 3 }, (_, i) => ({
    ...content.looks[0]!,
    lookId: `look-${i}`,
    audience: { code: "adult_women", label: "成年女性" },
    scenario: { code: i === 2 ? "casual" : "commute", label: i === 2 ? "休闲" : "通勤" },
    coverImage: { ...content.looks[0]!.coverImage, assetId: `test-asset-${i}` },
    sortOrder: (i + 1) as 1 | 2 | 3,
  }));
  const reader: DailyContentReader = {
    async read({ audience }) {
      return available && audience !== "men"
        ? {
            kind: "ready",
            body: {
              content,
              requestedFortuneDate: date,
              resolution: {
                expectedContentVersion: null,
                servedContentVersion: content.versions.contentVersion,
                versionChanged: false,
                reason: "current",
              },
            },
            cacheControl: "no-store",
            etag: "test",
            contentVersion: content.versions.contentVersion,
          }
        : { kind: "missing" };
    },
  };
  const c = (id: string, key = randomUUID(), admin = false): UserWriteContext => ({
    actorId: admin ? "operator-fixture" : id,
    actorKind: admin ? "admin" : "user",
    key,
    now: now.toISOString(),
    requestId: "test-user-request",
  });
  const update = (revision = 1) => ({
    revision,
    nickname: "测试用户",
    preferences: { audience: "women" as const, scenes: ["casual" as const] },
  });
  const session = async (id: string, openid = id) =>
    auth.createSession({
      appId: "user-operations-test",
      openId: openid,
      userId: id,
      tokenHash: hashWechatCredential(id),
      createdAt: now,
      expiresAt: new Date(now.getTime() + 3600000),
    });
  beforeAll(async () => {
    pool = new Pool({ connectionString: url, max: 8 });
    store = new UserOperationsStore(pool);
    auth = new PostgresWechatAuthStore(pool);
    service = new UserOperationsService(
      store,
      reader,
      new RequestContextResolver({ now: () => now }),
    );
  });
  beforeEach(async () => {
    user = randomUUID();
    other = randomUUID();
    available = true;
    await session(user);
    await session(other);
  });
  afterAll(async () => {
    await pool.query(
      `DELETE FROM user_operation_receipts WHERE user_id IN (SELECT user_id FROM wechat_users WHERE app_id='user-operations-test')`,
    );
    await pool.query(
      `DELETE FROM user_operation_events WHERE user_id IN (SELECT user_id FROM wechat_users WHERE app_id='user-operations-test')`,
    );
    await pool.query(
      `DELETE FROM feedback_reports WHERE user_id IN (SELECT user_id FROM wechat_users WHERE app_id='user-operations-test')`,
    );
    await pool.query(`DELETE FROM wechat_users WHERE app_id='user-operations-test'`);
    await pool.end();
  });
  it("saves one revision for concurrent retries and rejects stale or reused conflicting commands", async () => {
    const context = c(user);
    const rows = await Promise.all(
      Array.from({ length: 4 }, () => service.update(user, update(), context)),
    );
    expect(rows.every((r) => r.ok)).toBe(true);
    expect((await store.get(user))?.revision).toBe(2);
    expect(await service.update(user, { ...update(), nickname: "其他名字" }, context)).toEqual({
      ok: false,
      code: "USER_OPERATION_CONFLICT",
    });
    expect(await service.update(user, update(), c(user))).toEqual({
      ok: false,
      code: "USER_REVISION_CONFLICT",
    });
    expect((await store.get(other))?.nickname).toBe("");
    const first = rows[0]!;
    if (first.ok) expect(isContractSchema("UserProfileResponse", first.value)).toBe(true);
  });
  it("serializes same actor keys across different users without applying a second command", async () => {
    const context = c(user, randomUUID(), true);
    const results = await Promise.all([
      store.adminAction(
        user,
        { revision: 1, action: "revoke_sessions", reason: "测试撤销" },
        context,
      ),
      store.adminAction(
        other,
        { revision: 1, action: "revoke_sessions", reason: "测试撤销" },
        context,
      ),
    ]);
    expect(results.filter((r) => r.ok)).toHaveLength(1);
    expect(results.filter((r) => !r.ok && r.code === "USER_OPERATION_CONFLICT")).toHaveLength(1);
  });
  it("decodes and reduces avatars, rejects SVG and does not change another account", async () => {
    const png = await sharp({
      create: { width: 80, height: 100, channels: 3, background: "#ccaaaa" },
    })
      .png()
      .toBuffer();
    const result = await service.update(
      user,
      { ...update(), avatarBase64: png.toString("base64") },
      c(user),
    );
    expect(result.ok).toBe(true);
    const p = await store.get(user);
    expect(p?.avatarDataUrl).toMatch(/^data:image\/jpeg;base64,/);
    const image = Buffer.from(p!.avatarDataUrl!.split(",")[1]!, "base64");
    expect((await sharp(image).metadata()).width).toBe(256);
    expect(
      await service.update(
        other,
        {
          ...update(),
          avatarBase64: Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"></svg>').toString(
            "base64",
          ),
        },
        c(other),
      ),
    ).toEqual({ ok: false, code: "INVALID_ARGUMENT" });
    expect((await store.get(other))?.revision).toBe(1);
    expect((await store.get(other))?.avatarDataUrl).toBeNull();
  });
  it("keeps gender-independent preferences and gives the same ordered recommendation to both callers", async () => {
    await service.update(user, update(), c(user));
    const result = await service.recommendations(user, date);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value.looks[0]?.scenario.code).toBe("casual");
    expect(result.value.looks).toHaveLength(3);
    expect(isContractSchema("UserRecommendation", result.value)).toBe(true);
    expect((await service.profile(user)).ok).toBe(true);
    available = false;
    const gone = await service.recommendations(user, date);
    if (gone.ok) expect(gone.value.looks).toEqual([]);
  });
  it("saves either channel when pictures are missing and preserves existing preferences for other profile edits", async () => {
    expect(await service.recommendations(user, date)).toMatchObject({
      ok: true,
      value: {
        status: "ready",
        contentVersion: content.versions.contentVersion,
        preferences: { audience: "all" },
      },
    });
    const legacyContext = c(user);
    const legacyUpdate = {
      revision: 1,
      nickname: "旧用户",
      preferences: { audience: "all" as const, scenes: [] },
    };
    expect(await service.update(user, legacyUpdate, legacyContext)).toMatchObject({
      ok: true,
      value: { profile: { revision: 2, preferences: { audience: "all" } } },
    });
    available = false;
    const men = { ...update(2), preferences: { audience: "men" as const, scenes: [] } };
    expect(await service.update(user, men, c(user))).toMatchObject({
      ok: true,
      value: {
        profile: { revision: 3, preferences: { audience: "men" } },
        audienceOptions: [
          { audience: "all", enabled: false },
          { audience: "women", enabled: true },
          { audience: "men", enabled: true },
        ],
      },
    });
    const missing = await service.recommendations(user, date);
    expect(missing).toMatchObject({ ok: true, value: { status: "unavailable", looks: [] } });
    available = true;
    expect(await service.recommendations(user, date)).toMatchObject({
      ok: true,
      value: {
        contentVersion: content.versions.contentVersion,
        status: "insufficient",
        looks: [],
        preferences: { audience: "men" },
      },
    });
    available = false;
    expect(await service.update(user, { ...legacyUpdate, revision: 3 }, c(user))).toEqual({
      ok: false,
      code: "USER_PREFERENCE_UNAVAILABLE",
    });
    expect(await service.update(user, legacyUpdate, legacyContext)).toMatchObject({
      ok: true,
      value: { profile: { revision: 2, preferences: { audience: "all" } } },
    });
    expect(await service.update(user, { revision: 3, nickname: "新昵称" }, c(user))).toMatchObject({
      ok: true,
      value: { profile: { revision: 4, nickname: "新昵称", preferences: { audience: "men" } } },
    });
    expect(await service.update(user, update(4), c(user))).toMatchObject({
      ok: true,
      value: { profile: { revision: 5, preferences: { audience: "women", scenes: ["casual"] } } },
    });
    expect(await store.get(user)).toMatchObject({ preferences: { audience: "women" } });
  });
  it("records confirmation on the account, replays a retry, and preserves it on older profile updates", async () => {
    const version = OUTFIT_PREFERENCE_CONFIRMATION_VERSION;
    expect((await service.update(user, update(), c(user))).ok).toBe(true);
    expect((await store.get(user))?.preferences).not.toHaveProperty("audienceConfirmationVersion");

    const body = {
      ...update(2),
      preferences: { ...update(2).preferences, audienceConfirmationVersion: version },
    };
    expect(
      await service.update(
        user,
        { ...body, preferences: { ...body.preferences, audienceConfirmationVersion: version + 1 } },
        c(user),
      ),
    ).toEqual({ ok: false, code: "INVALID_ARGUMENT" });
    expect(
      await service.update(
        other,
        { ...body, revision: 1, preferences: { ...body.preferences, audience: "all" } },
        c(other),
      ),
    ).toEqual({ ok: false, code: "INVALID_ARGUMENT" });

    const confirmation = c(user);
    const saved = await service.update(user, body, confirmation);
    expect(saved).toMatchObject({
      ok: true,
      value: { profile: { revision: 3, preferences: { audienceConfirmationVersion: version } } },
    });
    expect(await service.update(user, body, confirmation)).toEqual(saved);

    const secondSession = await session(randomUUID(), user);
    expect(secondSession?.userId).toBe(user);
    const restored = await service.profile(secondSession!.userId);
    expect(restored).toEqual(saved);
    if (restored.ok) {
      expect(isContractSchema("UserProfileResponse", restored.value)).toBe(true);
      expect(isUserResponse("UserProfileResponse", restored.value)).toBe(true);
    }

    const oldClient = await service.update(
      user,
      { ...update(3), preferences: { audience: "men", scenes: [] } },
      c(user),
    );
    expect(oldClient).toMatchObject({
      ok: true,
      value: {
        profile: {
          revision: 4,
          preferences: { audience: "men", audienceConfirmationVersion: version },
        },
      },
    });
    const admin = await store.detail(user);
    expect(admin?.profile.preferences).toEqual({ audience: "men", scenes: [] });
    const list = await store.list({ offset: 0, q: user }, now.toISOString());
    expect(list.items[0]?.preferences).toEqual({ audience: "men", scenes: [] });
    const recommendation = await service.recommendations(user, date);
    expect(recommendation).toMatchObject({
      ok: true,
      value: { preferences: { audience: "men", scenes: [] } },
    });
    if (recommendation.ok)
      expect(recommendation.value.preferences).not.toHaveProperty("audienceConfirmationVersion");
  });
  it("makes suspension revoke all sessions and reject new logins; restoring requires a fresh login", async () => {
    const input = { revision: 1, action: "suspend" as const, reason: "异常账号测试" };
    expect((await service.adminAction(user, input, c(user, randomUUID(), true))).ok).toBe(true);
    expect(await auth.findSession(hashWechatCredential(user), now)).toBeNull();
    expect(await session(randomUUID(), user)).toBeNull();
    expect(await service.update(user, update(2), c(user))).toEqual({
      ok: false,
      code: "USER_ACCOUNT_RESTRICTED",
    });
    expect(
      (
        await service.adminAction(
          user,
          { revision: 2, action: "restore", reason: "问题已处理" },
          c(user, randomUUID(), true),
        )
      ).ok,
    ).toBe(true);
    expect(await auth.findSession(hashWechatCredential(user), now)).toBeNull();
    const tokenOwner = randomUUID();
    const restored = await session(tokenOwner, user);
    expect(restored?.userId).toBe(user);
    expect((await auth.findSession(hashWechatCredential(tokenOwner), now))?.userId).toBe(user);
  });
  it("scopes feedback to its author, binds the actual version and retains an idempotent admin reply", async () => {
    const body = {
      category: "content_error" as const,
      message: "这件衣服不合适",
      fortuneDate: date,
      contentVersion: content.versions.contentVersion,
      lookId: content.looks[0]!.lookId,
    };
    const context = c(user);
    const submitted = await service.createFeedback(user, body, context);
    expect(submitted.ok).toBe(true);
    expect(await service.createFeedback(user, body, context)).toEqual(submitted);
    expect((await store.feedbackList(0, other)).total).toBe(0);
    if (!submitted.ok) return;
    const reply = await service.updateFeedback(
      submitted.value.id,
      { revision: 1, status: "resolved", handlingNote: "已核对并调整对应日期。" },
      c(user, randomUUID(), true),
    );
    expect(reply.ok).toBe(true);
    const list = await store.feedbackList(0, user);
    expect(list.items[0]?.handlingNote).toBe("已核对并调整对应日期。");
    expect(isContractSchema("UserFeedbackList", list)).toBe(true);
    expect(
      await service.createFeedback(user, { ...body, lookId: "made-up-look" }, c(user)),
    ).toEqual({ ok: false, code: "USER_OPERATION_CONFLICT" });
  });
  it("requires the owner deletion request and erases profile, favorites and feedback before allowing a new identity", async () => {
    expect(
      await service.adminAction(
        user,
        { revision: 1, action: "complete_deletion", reason: "测试" },
        c(user, randomUUID(), true),
      ),
    ).toEqual({ ok: false, code: "USER_OPERATION_CONFLICT" });
    await service.update(user, update(), c(user));
    await pool.query(
      `INSERT INTO outfit_favorites(user_id,fortune_date,look_id,content_version,saved_at) VALUES($1,$2,'test-look','test-version',$3)`,
      [user, date, now],
    );
    const request = await service.accountRequest(
      user,
      { revision: 2, action: "request_deletion", reason: "本人希望注销" },
      c(user),
    );
    expect(request.ok).toBe(true);
    const closed = await service.adminAction(
      user,
      { revision: 3, action: "complete_deletion", reason: "根据本人申请处理" },
      c(user, randomUUID(), true),
    );
    expect(closed.ok).toBe(true);
    expect(await store.get(user)).toMatchObject({
      status: "closed",
      nickname: "",
      avatarDataUrl: null,
      preferences: { audience: "all", scenes: [] },
    });
    expect(
      (await pool.query("SELECT * FROM outfit_favorites WHERE user_id=$1", [user])).rowCount,
    ).toBe(0);
    expect(await auth.findSession(hashWechatCredential(user), now)).toBeNull();
    const next = await session(randomUUID(), user);
    expect(next?.userId).not.toBe(user);
  });
  it("returns searchable admin rows and detail without WeChat identifiers or credentials", async () => {
    await service.update(user, update(), c(user));
    const result = await store.list({ offset: 0, q: user }, now.toISOString());
    expect(isContractSchema("AdminUserList", result)).toBe(true);
    expect(result.items).toHaveLength(1);
    expect(JSON.stringify(result)).not.toContain("open_id");
    const detail = await store.detail(user);
    expect(isContractSchema("AdminUserDetail", detail)).toBe(true);
    expect(detail?.events[0]?.action).toBe("profile_updated");
  });
});
