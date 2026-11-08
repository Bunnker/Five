import "reflect-metadata";
import { Module } from "@nestjs/common";
import { NestFactory } from "@nestjs/core";
import { FastifyAdapter, type NestFastifyApplication } from "@nestjs/platform-fastify";
import { beforeAll, afterAll, beforeEach, describe, expect, it } from "vitest";
import { FavoritesController } from "./favorites.controller";
import { FavoritesService, FAVORITES_SERVICE } from "./favorites.service";
import type { FavoritesStore, FavoriteRecord } from "./favorites.store";
import { WechatAuthService } from "../wechat-auth/wechat-auth.service";
import {
  FakeWechatExchange,
  MemoryWechatStore,
  MutableWechatClock,
} from "../wechat-auth/wechat-auth.test-support";
import { installWechatAuthProtection } from "../wechat-auth/wechat-auth.protection";
import { installPublicAccessGate } from "../http/public-access-gate";
import { createDemoDailyContent } from "../today/demo-published-content.reader";
import type { DailyContentReader } from "../today/daily-content.controller";
const clock = new MutableWechatClock(),
  auth = new WechatAuthService(new FakeWechatExchange(), new MemoryWechatStore(), clock);
const rows = new Map<string, FavoriteRecord>();
const store: FavoritesStore = {
  async list(user, offset) {
    const own = [...rows].filter(([key]) => key.startsWith(user + ":")).map(([, v]) => v);
    return { records: own.slice(offset, offset + 20), total: own.length };
  },
  async get(user, date, id) {
    return rows.get(`${user}:${date}:${id}`) ?? null;
  },
  async save(user, row) {
    rows.set(`${user}:${row.fortuneDate}:${row.lookId}`, row);
    return true;
  },
  async remove(user, date, id) {
    rows.delete(`${user}:${date}:${id}`);
  },
};
let available = true,
  changed = false,
  stopped = false;
const date = "2026-08-09";
const content = createDemoDailyContent(date);
if (!content) throw new Error("Missing test content");
const look = content.looks[0];
if (!look) throw new Error("Missing test look");
const reader: DailyContentReader = {
  async read() {
    return available
      ? {
          kind: "ready",
          contentVersion: changed ? "changed" : content.versions.contentVersion,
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
        }
      : { kind: "missing" };
  },
};
const service = new FavoritesService(store, reader, clock);
@Module({
  controllers: [FavoritesController],
  providers: [
    { provide: WechatAuthService, useValue: auth },
    { provide: FAVORITES_SERVICE, useValue: service },
  ],
})
class TestModule {}
describe("Account favorite HTTP behavior", () => {
  let app: NestFastifyApplication, token: string, other: string;
  const path = `/api/v1/me/favorites/${date}/${encodeURIComponent(look.lookId)}`;
  const request = (
    method: "GET" | "PUT" | "DELETE",
    url = path,
    payload?: unknown,
    bearer = token,
  ) =>
    app.inject({
      method,
      url,
      headers: {
        authorization: `Bearer ${bearer}`,
        "content-type": payload ? "application/json" : "text/plain",
      },
      ...(payload ? { payload } : {}),
    });
  beforeAll(async () => {
    app = await NestFactory.create<NestFastifyApplication>(
      TestModule,
      new FastifyAdapter({ logger: false }),
      { logger: false },
    );
    installWechatAuthProtection(app.getHttpAdapter().getInstance(), clock);
    installPublicAccessGate(app.getHttpAdapter().getInstance(), {
      async getPublicAccessControl() {
        return { publiclyEnabled: !stopped };
      },
    });
    await app.init();
  });
  beforeEach(async () => {
    rows.clear();
    available = true;
    changed = false;
    stopped = false;
    clock.instant = new Date(clock.instant.getTime() + 61000);
    const a = await auth.login("a" + clock.now().getTime()),
      b = await auth.login("other" + clock.now().getTime());
    if (a.kind !== "success" || b.kind !== "success") throw new Error("Login fixture failed");
    token = a.value.accessToken;
    other = b.value.accessToken;
  });
  afterAll(() => app.close());
  it("requires a real session and rejects caller-supplied identity", async () => {
    expect((await request("GET", path, undefined, "bad")).statusCode).toBe(401);
    expect(
      (
        await request("PUT", path, {
          contentVersion: content.versions.contentVersion,
          userId: "victim",
        })
      ).statusCode,
    ).toBe(400);
    expect(rows.size).toBe(0);
  });
  it("saves, lists privately, and cancels without affecting another account", async () => {
    for (let i = 0; i < 2; i++)
      expect(
        (await request("PUT", path, { contentVersion: content.versions.contentVersion }))
          .statusCode,
      ).toBe(200);
    expect(rows.size).toBe(1);
    const list = await request("GET", "/api/v1/me/favorites");
    expect(list.headers["cache-control"]).toBe("no-store");
    expect(list.headers["x-request-id"]).toBeTruthy();
    expect(list.json().total).toBe(1);
    expect((await request("GET", "/api/v1/me/favorites", undefined, other)).json().total).toBe(0);
    expect((await request("DELETE", path, undefined, other)).statusCode).toBe(204);
    expect(rows.size).toBe(1);
    expect((await request("DELETE")).statusCode).toBe(204);
    expect((await request("DELETE")).statusCode).toBe(204);
    expect(rows.size).toBe(0);
  });
  it("never returns stale previews after withdrawal or version replacement", async () => {
    await request("PUT", path, { contentVersion: content.versions.contentVersion });
    changed = true;
    expect((await request("GET", "/api/v1/me/favorites")).json().items[0].preview).toBeNull();
    expect(
      (await request("PUT", path, { contentVersion: content.versions.contentVersion })).statusCode,
    ).toBe(409);
    changed = false;
    available = false;
    expect((await request("GET", "/api/v1/me/favorites")).json().items[0].preview).toBeNull();
    expect(
      (await request("PUT", path, { contentVersion: content.versions.contentVersion })).statusCode,
    ).toBe(404);
  });
  it("blocks content on emergency stop but permits removing own bookmark", async () => {
    await request("PUT", path, { contentVersion: content.versions.contentVersion });
    stopped = true;
    expect((await request("GET", "/api/v1/me/favorites")).statusCode).toBe(503);
    expect(
      (await request("PUT", path, { contentVersion: content.versions.contentVersion })).statusCode,
    ).toBe(503);
    expect((await request("DELETE")).statusCode).toBe(204);
  });
  it("rejects access after logout and malformed pagination", async () => {
    expect((await request("GET", "/api/v1/me/favorites?offset=-1")).statusCode).toBe(400);
    await auth.logout(token);
    expect((await request("GET", "/api/v1/me/favorites")).statusCode).toBe(401);
  });
});
