import "reflect-metadata";

import { Module } from "@nestjs/common";
import { NestFactory } from "@nestjs/core";
import { FastifyAdapter, type NestFastifyApplication } from "@nestjs/platform-fastify";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

import { AppModule } from "../app.module";
import { WechatAuthController } from "./wechat-auth.controller";
import { installWechatAuthProtection } from "./wechat-auth.protection";
import { hashWechatCredential, WechatAuthService } from "./wechat-auth.service";
import {
  FakeWechatExchange,
  MemoryWechatStore,
  MutableWechatClock,
} from "./wechat-auth.test-support";

const store = new MemoryWechatStore();
const exchange = new FakeWechatExchange();
const clock = new MutableWechatClock();
const service = new WechatAuthService(exchange, store, clock);
const loginPath = "/api/v1/auth/wechat/sessions";
const sessionPath = "/api/v1/auth/session";

@Module({
  controllers: [WechatAuthController],
  providers: [{ provide: WechatAuthService, useValue: service }],
})
class AuthTestModule {}

describe("WeChat user authentication HTTP", () => {
  let app: NestFastifyApplication;
  let registeredApp: NestFastifyApplication;
  let oldDatabaseUrl: string | undefined;
  let source = 0;
  const requestId = "wechat-test-request";
  const options = () => ({
    headers: { "x-request-id": requestId },
    remoteAddress: `198.51.100.${source}`,
  });
  const login = (code = "fresh-code") =>
    app.inject({ ...options(), method: "POST", url: loginPath, payload: { code } });
  const session = (token: string, method: "GET" | "DELETE" = "GET") =>
    app.inject({
      ...options(),
      method,
      url: sessionPath,
      headers: {
        ...options().headers,
        authorization: `Bearer ${token}`,
        "content-type": "text/plain",
      },
    });

  beforeAll(async () => {
    app = await NestFactory.create<NestFastifyApplication>(
      AuthTestModule,
      new FastifyAdapter({ logger: false }),
      { logger: false },
    );
    installWechatAuthProtection(app.getHttpAdapter().getInstance(), clock);
    await app.init();
    oldDatabaseUrl = process.env.DATABASE_URL;
    process.env.DATABASE_URL ??= "postgresql://five:five@127.0.0.1:1/five";
    registeredApp = await NestFactory.create<NestFastifyApplication>(
      AppModule,
      new FastifyAdapter({ logger: false }),
      { logger: false },
    );
    await registeredApp.init();
  });
  beforeEach(() => {
    source += 1;
    store.reset();
    exchange.calls = [];
    exchange.appId = "wx-test-only";
    clock.instant = new Date("2026-09-11T08:00:00.000Z");
  });
  afterAll(async () => {
    await app.close();
    await registeredApp.close();
    if (oldDatabaseUrl === undefined) delete process.env.DATABASE_URL;
    else process.env.DATABASE_URL = oldDatabaseUrl;
  });

  it("returns only an opaque user and token; accepts bodyless text/plain GET and DELETE", async () => {
    const response = await login();
    expect(response.statusCode).toBe(200);
    expect(response.headers["cache-control"]).toBe("no-store");
    expect(response.headers["x-request-id"]).toBe(requestId);
    const result = response.json<{
      accessToken: string;
      user: { id: string };
      tokenType: string;
      expiresAt: string;
    }>();
    expect(Object.keys(result).sort()).toEqual(["accessToken", "expiresAt", "tokenType", "user"]);
    expect(result.accessToken).toMatch(/^[A-Za-z0-9_-]{43}$/u);
    expect(result.tokenType).toBe("Bearer");
    expect(result.expiresAt).toBe("2026-09-18T08:00:00.000Z");
    expect(Object.keys(result.user)).toEqual(["id"]);
    expect(result.user.id).toMatch(/^[0-9a-f-]{36}$/u);
    expect(response.body).not.toMatch(
      /openid|session_key|unionid|AppSecret|private-openid|administrator|roles/iu,
    );
    expect(store.sessions.has(hashWechatCredential(result.accessToken))).toBe(true);
    expect(JSON.stringify([...store.sessions.entries()])).not.toContain(result.accessToken);
    const restored = await session(result.accessToken);
    expect(restored.statusCode).toBe(200);
    expect(restored.json()).toEqual({ user: result.user, expiresAt: result.expiresAt });
    for (let attempt = 0; attempt < 2; attempt += 1) {
      const loggedOut = await session(result.accessToken, "DELETE");
      expect(loggedOut.statusCode).toBe(204);
      expect(loggedOut.body).toBe("");
      expect(loggedOut.headers["cache-control"]).toBe("no-store");
    }
    const revoked = await session(result.accessToken);
    expect(revoked.statusCode).toBe(401);
    expect(revoked.json()).toMatchObject({
      error: { code: "UNAUTHENTICATED" },
    });
  });

  it("rejects an empty JSON DELETE without revoking a valid session", async () => {
    const result = (await login()).json<{ accessToken: string }>();
    const response = await app.inject({
      ...options(),
      method: "DELETE",
      url: sessionPath,
      headers: {
        ...options().headers,
        authorization: `Bearer ${result.accessToken}`,
        "content-type": "application/json",
      },
    });
    expect(response.statusCode).toBe(400);
    expect(response.headers["cache-control"]).toBe("no-store");
    expect(response.json()).toMatchObject({ error: { code: "INVALID_ARGUMENT", requestId } });
    expect((await session(result.accessToken)).statusCode).toBe(200);
    expect((await session(result.accessToken, "DELETE")).statusCode).toBe(204);
    expect((await session(result.accessToken)).statusCode).toBe(401);
  });

  it("uses one user for concurrent logins, with independent sessions and one-time codes", async () => {
    const responses = await Promise.all([
      login("concurrent-a"),
      login("concurrent-b"),
      login("concurrent-a"),
    ]);
    expect(responses.map((response) => response.statusCode).sort()).toEqual([200, 200, 401]);
    const successful = responses
      .filter((response) => response.statusCode === 200)
      .map((response) => response.json<{ accessToken: string; user: { id: string } }>());
    expect(successful[0]?.user).toEqual(successful[1]?.user);
    expect(successful[0]?.accessToken).not.toBe(successful[1]?.accessToken);
    expect(exchange.calls).toHaveLength(2);
    expect(store.users.size).toBe(1);
    expect(store.sessions.size).toBe(2);
    expect(JSON.stringify([...store.claims.keys()])).not.toContain("concurrent-a");
    const other = (await login("other-user")).json<{ user: { id: string } }>();
    expect(other.user).not.toEqual(successful[0]?.user);
  });

  it("expires a session exactly at its expiry", async () => {
    const result = (await login()).json<{ accessToken: string }>();
    clock.instant = new Date("2026-09-18T07:59:59.999Z");
    expect((await session(result.accessToken)).statusCode).toBe(200);
    clock.instant = new Date("2026-09-18T08:00:00.000Z");
    expect((await session(result.accessToken)).statusCode).toBe(401);
  });

  it.each([
    undefined,
    "Basic abc",
    "Bearer admin-session-cookie",
    `Bearer ${"a".repeat(42)}`,
    `Bearer ${"a".repeat(44)}`,
  ])("rejects missing or malformed authorization %s", async (authorization) => {
    for (const method of ["GET", "DELETE"] as const) {
      const response = await app.inject({
        ...options(),
        method,
        url: sessionPath,
        headers: authorization ? { authorization } : {},
      });
      expect(response.statusCode).toBe(401);
      expect(response.json()).toMatchObject({ error: { code: "UNAUTHENTICATED" } });
      expect(response.headers["cache-control"]).toBe("no-store");
    }
  });

  it("rejects unknown tokens on GET but keeps valid-format DELETE idempotent", async () => {
    expect((await session("x".repeat(43))).statusCode).toBe(401);
    expect((await session("x".repeat(43), "DELETE")).statusCode).toBe(204);
  });

  it.each([
    {},
    { code: "" },
    { code: "a".repeat(257) },
    { code: "spaces invalid" },
    { code: "good", openid: "attacker" },
    { code: "good", userId: "admin" },
    [],
  ])("rejects caller identity or invalid body", async (payload) => {
    const response = await app.inject({ ...options(), method: "POST", url: loginPath, payload });
    expect(response.statusCode).toBe(400);
    expect(response.json()).toMatchObject({ error: { code: "INVALID_ARGUMENT" } });
    expect(exchange.calls).toHaveLength(0);
  });

  it.each(["invalid", "unavailable", "throw"])(
    "maps exchange outcome %s without leaking details",
    async (code) => {
      const response = await login(code);
      expect(response.statusCode).toBe(code === "invalid" ? 401 : 503);
      expect(response.json()).toMatchObject({
        error: { code: code === "invalid" ? "AUTHENTICATION_FAILED" : "WECHAT_AUTH_UNAVAILABLE" },
      });
      expect(response.body).not.toMatch(/openid|session_key|AppSecret|database secret/iu);
      expect(store.sessions.size).toBe(0);
    },
  );

  it("fails safely when configuration or storage is unavailable", async () => {
    exchange.appId = null;
    expect((await login()).statusCode).toBe(503);
    expect(exchange.calls).toHaveLength(0);
    exchange.appId = "wx-test-only";
    store.fail = true;
    for (const response of [
      await login(),
      await session("x".repeat(43)),
      await session("x".repeat(43), "DELETE"),
    ]) {
      expect(response.statusCode).toBe(503);
      expect(response.body).not.toContain("database secret");
      expect(response.headers["retry-after"]).toBe("30");
    }
  });

  it("rejects the 31st source request before parsing and recovers after a minute", async () => {
    for (let attempt = 0; attempt < 30; attempt += 1) {
      expect(
        (await app.inject({ ...options(), method: "POST", url: loginPath, payload: {} }))
          .statusCode,
      ).toBe(400);
    }
    const limited = await login();
    expect(limited.statusCode).toBe(429);
    expect(limited.headers["retry-after"]).toBe("60");
    expect(limited.headers["cache-control"]).toBe("no-store");
    expect(exchange.calls).toHaveLength(0);
    clock.instant = new Date(clock.instant.getTime() + 60_000);
    expect((await login()).statusCode).toBe(200);
  });

  it.each(["{", JSON.stringify({ code: "x".repeat(1024 * 1024) })])(
    "normalizes parser errors through the real module before controller invocation",
    async (payload) => {
      const response = await registeredApp.inject({
        method: "POST",
        url: loginPath,
        payload,
        headers: { "content-type": "application/json", "x-request-id": requestId },
      });
      expect(response.statusCode).toBe(400);
      expect(response.headers["cache-control"]).toBe("no-store");
      expect(response.headers["x-request-id"]).toBe(requestId);
      expect(response.json()).toEqual({
        error: {
          code: "INVALID_ARGUMENT",
          details: {},
          message: "登录信息格式无效，请重试。",
          requestId,
          retryable: false,
        },
      });
    },
  );

  it("does not accept administrator cookies as a user session", async () => {
    const response = await app.inject({
      ...options(),
      method: "GET",
      url: sessionPath,
      headers: { cookie: "five_admin_session=administrator-session" },
    });
    expect(response.statusCode).toBe(401);
  });

  it("does not grant administrative identity to a valid WeChat user token", async () => {
    const result = (await login()).json<{ accessToken: string }>();
    const response = await registeredApp.inject({
      method: "GET",
      url: "/admin/api/v1/auth/session",
      headers: {
        authorization: `Bearer ${result.accessToken}`,
        cookie: `five_admin_session=${result.accessToken}`,
      },
    });
    expect(response.statusCode).toBe(401);
    expect(response.json()).toMatchObject({ error: { code: "UNAUTHENTICATED" } });
  });

  it("ignores rotating forwarded IP headers on direct untrusted requests", async () => {
    for (let attempt = 0; attempt <= 30; attempt += 1) {
      const response = await app.inject({
        ...options(),
        method: "POST",
        url: loginPath,
        headers: { ...options().headers, "x-forwarded-for": `203.0.113.${attempt}` },
        payload: {},
      });
      expect(response.statusCode).toBe(attempt < 30 ? 400 : 429);
    }
  });
});
