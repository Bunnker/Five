import type { Clock } from "../request-context/request-context-resolver";
import type {
  CreateWechatSessionInput,
  WechatAuthStore,
  WechatSessionRecord,
} from "./wechat-auth.store";
import type { WechatCodeExchange, WechatExchangeResult } from "./wechat-code.exchange";

export class MutableWechatClock implements Clock {
  instant = new Date("2026-09-11T08:00:00.000Z");
  now(): Date {
    return new Date(this.instant);
  }
}

export class MemoryWechatStore implements WechatAuthStore {
  readonly users = new Map<string, string>();
  readonly sessions = new Map<string, CreateWechatSessionInput & { revoked: boolean }>();
  readonly claims = new Map<string, number>();
  fail = false;
  async claimLoginCode(
    appId: string,
    codeHash: string,
    now: Date,
    expiresAt: Date,
  ): Promise<boolean> {
    if (this.fail) throw new Error("database secret should not leak");
    const key = `${appId}:${codeHash}`;
    if ((this.claims.get(key) ?? 0) > now.getTime()) return false;
    this.claims.set(key, expiresAt.getTime());
    return true;
  }
  async createSession(input: CreateWechatSessionInput): Promise<WechatSessionRecord> {
    if (this.fail) throw new Error("database secret should not leak");
    const key = `${input.appId}:${input.openId}`;
    const userId = this.users.get(key) ?? input.userId;
    this.users.set(key, userId);
    this.sessions.set(input.tokenHash, { ...input, userId, revoked: false });
    return { userId, expiresAt: input.expiresAt };
  }
  async findSession(tokenHash: string, now: Date): Promise<WechatSessionRecord | null> {
    if (this.fail) throw new Error("database secret should not leak");
    const row = this.sessions.get(tokenHash);
    return row && !row.revoked && row.expiresAt > now
      ? { userId: row.userId, expiresAt: row.expiresAt }
      : null;
  }
  async revokeSession(tokenHash: string): Promise<void> {
    if (this.fail) throw new Error("database secret should not leak");
    const row = this.sessions.get(tokenHash);
    if (row) row.revoked = true;
  }
  reset(): void {
    this.users.clear();
    this.sessions.clear();
    this.claims.clear();
    this.fail = false;
  }
}

export class FakeWechatExchange implements WechatCodeExchange {
  appId: string | null = "wx-test-only";
  calls: string[] = [];
  async exchange(code: string): Promise<WechatExchangeResult> {
    this.calls.push(code);
    if (code === "invalid") return { kind: "invalid_code" };
    if (code === "unavailable") return { kind: "unavailable" };
    if (code === "throw") throw new Error("AppSecret openid session_key should not leak");
    return {
      kind: "authenticated",
      openId: code.startsWith("other") ? "other-openid" : "private-openid",
    };
  }
}
