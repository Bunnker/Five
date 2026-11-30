import "reflect-metadata";
import { Module } from "@nestjs/common";
import { NestFactory } from "@nestjs/core";
import { FastifyAdapter, type NestFastifyApplication } from "@nestjs/platform-fastify";
import { beforeAll, afterAll, describe, it, expect, vi } from "vitest";
import {
  isUserResponse,
  OUTFIT_PREFERENCE_CONFIRMATION_VERSION,
} from "@five/api-contract/user-account";
import { UserAccountController } from "./user-account.controller";
import { AdminUsersController } from "./admin-users.controller";
import { USER_OPERATIONS } from "./user-operations.service";
import { WechatAuthService } from "../wechat-auth/wechat-auth.service";
import { FAVORITES_SERVICE } from "../favorites/favorites.service";
import { installPublicAccessGate } from "../http/public-access-gate";
const user = "00000000-0000-4000-8000-000000000001";
const profile = {
  id: user,
  nickname: "本人",
  avatarDataUrl: null,
  preferences: { audience: "all", scenes: [] },
  status: "active",
  revision: 1,
  createdAt: "2026-09-17T02:00:00Z",
  lastLoginAt: "2026-09-17T02:00:00Z",
  deletionRequestedAt: null,
};
const users = {
  profile: vi.fn(async (id: string) => ({
    ok: true,
    value: { profile: { ...profile, id }, audienceOptions: [] },
  })),
  update: vi.fn(),
  createFeedback: vi.fn(async () => ({ ok: true, value: { id: "feedback-created" } })),
  store: { list: vi.fn() },
  now: () => profile.createdAt,
};
const auth = {
  session: async () => ({
    kind: "success",
    value: { user: { id: user }, expiresAt: "2026-09-24T02:00:00Z" },
  }),
};
@Module({
  controllers: [UserAccountController, AdminUsersController],
  providers: [
    { provide: WechatAuthService, useValue: auth },
    { provide: USER_OPERATIONS, useValue: users },
    { provide: FAVORITES_SERVICE, useValue: {} },
  ],
})
class Fixture {}
describe("User account HTTP ownership and scope", () => {
  let app: NestFastifyApplication;
  let stopped = false;
  beforeAll(async () => {
    app = await NestFactory.create<NestFastifyApplication>(Fixture, new FastifyAdapter(), {
      logger: false,
    });
    installPublicAccessGate(app.getHttpAdapter().getInstance(), {
      getPublicAccessControl: async () => ({ publiclyEnabled: !stopped }),
    });
    await app.init();
  });
  afterAll(() => app.close());
  const headers = { authorization: "Bearer " + "a".repeat(43), "x-request-id": "user-http-test" };
  it("requires login and never substitutes a query user id for the authenticated owner", async () => {
    expect((await app.inject({ url: "/api/v1/me/profile" })).statusCode).toBe(401);
    const result = await app.inject({ url: "/api/v1/me/profile?userId=someone-else", headers });
    expect(result.statusCode).toBe(200);
    expect(result.headers["cache-control"]).toBe("no-store");
    expect(result.json().profile.id).toBe(user);
    expect(users.profile).toHaveBeenLastCalledWith(user);
  });
  it("rejects injected user ids, missing idempotency and unsupported fields before saving", async () => {
    const body = { revision: 1, nickname: "名字", preferences: { audience: "all", scenes: [] } };
    for (const payload of [{ ...body, userId: "another" }, { ...body, gender: "male" }, body]) {
      const result = await app.inject({
        url: "/api/v1/me/profile",
        method: "PUT",
        headers,
        payload,
      });
      expect(result.statusCode).toBe(400);
    }
    expect(users.update).not.toHaveBeenCalled();
  });
  it("accepts the explicit preference confirmation and returns it in the profile response", async () => {
    const preferences = {
      audience: "women",
      scenes: [],
      audienceConfirmationVersion: OUTFIT_PREFERENCE_CONFIRMATION_VERSION,
    };
    const body = { revision: 1, nickname: profile.nickname, preferences };
    const value = {
      profile: { ...profile, revision: 2, preferences },
      audienceOptions: [
        { audience: "all", enabled: false, message: "" },
        { audience: "women", enabled: true, message: "" },
        { audience: "men", enabled: true, message: "" },
      ],
    };
    const request = {
      url: "/api/v1/me/profile",
      method: "PUT" as const,
      headers: { ...headers, "idempotency-key": "outfit-confirmation-http-request" },
    };
    const invalid = await app.inject({
      ...request,
      payload: {
        ...body,
        preferences: { ...preferences, audienceConfirmationVersion: "1" },
      },
    });
    expect(invalid.statusCode).toBe(400);
    expect(users.update).not.toHaveBeenCalled();

    users.update.mockResolvedValueOnce({ ok: true, value });
    const response = await app.inject({ ...request, payload: body });
    expect(response.statusCode).toBe(200);
    expect(users.update).toHaveBeenCalledWith(user, body, expect.any(Object));
    expect(isUserResponse("UserProfileResponse", response.json())).toBe(true);
    expect(response.json().profile.preferences).toEqual(preferences);
  });
  it("does not grant an ordinary user access to admin lists or account actions", async () => {
    for (const url of ["/admin/api/v1/users", "/admin/api/v1/users/" + user])
      expect((await app.inject({ url, headers })).statusCode).toBe(401);
    expect(users.store.list).not.toHaveBeenCalled();
  });
  it("returns the contracted 200 for a successful feedback POST", async () => {
    const response = await app.inject({
      url: "/api/v1/me/feedback",
      method: "POST",
      headers: { ...headers, "idempotency-key": "feedback-http-request" },
      payload: {
        category: "product_feedback",
        message: "测试反馈",
        fortuneDate: "2026-09-17",
        contentVersion: "content-test",
        lookId: null,
      },
    });
    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual({ id: "feedback-created" });
  });
  it("blocks personalized content under emergency stop while allowing profile access", async () => {
    stopped = true;
    expect(
      (await app.inject({ url: "/api/v1/me/recommendations/2026-09-17", headers })).statusCode,
    ).toBe(503);
    expect((await app.inject({ url: "/api/v1/me/profile", headers })).statusCode).toBe(200);
    stopped = false;
  });
});
