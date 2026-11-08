import { describe, expect, it } from "vitest";
import { isWechatLoginRequest, isWechatLoginResponse, isWechatSession } from "./wechat-auth";

const session = { expiresAt: "2026-09-18T00:00:00.000Z", user: { id: "wechat-user-example" } };
const login = { ...session, accessToken: "t".repeat(43), tokenType: "Bearer" };

describe("WeChat public authentication contract", () => {
  it("accepts the documented request and session wire shapes", () => {
    expect(isWechatLoginRequest({ code: "one-use-wechat-code" })).toBe(true);
    expect(isWechatLoginResponse(login)).toBe(true);
    expect(isWechatSession(session)).toBe(true);
  });
  it("rejects caller-controlled identities and invalid login codes", () => {
    for (const request of [
      null,
      [],
      {},
      { code: "" },
      { code: "code\n" },
      { code: "a".repeat(257) },
      { code: "valid", openid: "forged" },
      { code: "valid", userId: "another-user" },
    ]) {
      expect(isWechatLoginRequest(request)).toBe(false);
    }
  });
  it("rejects upstream identity or secrets leaking into session responses", () => {
    expect(isWechatLoginResponse({ ...login, openid: "must-stay-on-server" })).toBe(false);
    expect(isWechatLoginResponse({ ...login, session_key: "must-stay-on-server" })).toBe(false);
    expect(isWechatSession({ ...session, user: { id: "user", openid: "private" } })).toBe(false);
    expect(isWechatSession({ ...session, accessToken: login.accessToken })).toBe(false);
  });
  it("rejects malformed token, expiry or user values before client storage", () => {
    for (const value of [
      { ...login, accessToken: "short" },
      { ...login, tokenType: "Basic" },
      { ...login, expiresAt: "tomorrow" },
      { ...login, user: { id: "" } },
      { ...login, user: null },
    ])
      expect(isWechatLoginResponse(value)).toBe(false);
  });
});
