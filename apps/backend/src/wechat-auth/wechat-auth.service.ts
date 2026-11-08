import { createHash, randomBytes, randomUUID } from "node:crypto";

import type { components } from "@five/api-contract";
import { isWechatAccessToken } from "@five/api-contract/wechat-auth";

import type { Clock } from "../request-context/request-context-resolver";
import type { WechatAuthStore } from "./wechat-auth.store";
import type { WechatCodeExchange } from "./wechat-code.exchange";

type LoginResponse = components["schemas"]["WechatLoginResponse"];
type SessionResponse = components["schemas"]["WechatSession"];
export type WechatAuthFailure =
  | "AUTHENTICATION_FAILED"
  | "UNAUTHENTICATED"
  | "WECHAT_AUTH_UNAVAILABLE"
  | "USER_ACCOUNT_RESTRICTED";
export type WechatAuthResult<T> =
  { kind: "success"; value: T } | { kind: "failure"; code: WechatAuthFailure };

const SESSION_LIFETIME_MILLISECONDS = 7 * 24 * 60 * 60 * 1_000;
const CODE_CLAIM_LIFETIME_MILLISECONDS = 10 * 60 * 1_000;

export function hashWechatCredential(value: string): string {
  return createHash("sha256").update(value).digest("hex");
}

export function parseWechatBearer(value: string | undefined): string | null {
  const match = /^Bearer (\S+)$/iu.exec(value ?? "");
  return isWechatAccessToken(match?.[1]) ? match[1] : null;
}

export class WechatAuthService {
  constructor(
    private readonly exchange: WechatCodeExchange,
    private readonly store: WechatAuthStore,
    private readonly clock: Clock,
  ) {}

  async login(code: string): Promise<WechatAuthResult<LoginResponse>> {
    const appId = this.exchange.appId;
    if (appId === null) return { kind: "failure", code: "WECHAT_AUTH_UNAVAILABLE" };
    try {
      const claimedAt = this.clock.now();
      const claimed = await this.store.claimLoginCode(
        appId,
        hashWechatCredential(code),
        claimedAt,
        new Date(claimedAt.getTime() + CODE_CLAIM_LIFETIME_MILLISECONDS),
      );
      if (!claimed) return { kind: "failure", code: "AUTHENTICATION_FAILED" };
      const identity = await this.exchange.exchange(code);
      if (identity.kind !== "authenticated") {
        return {
          kind: "failure",
          code:
            identity.kind === "invalid_code" ? "AUTHENTICATION_FAILED" : "WECHAT_AUTH_UNAVAILABLE",
        };
      }
      const now = this.clock.now();
      const accessToken = randomBytes(32).toString("base64url");
      const session = await this.store.createSession({
        appId,
        openId: identity.openId,
        userId: randomUUID(),
        tokenHash: hashWechatCredential(accessToken),
        createdAt: now,
        expiresAt: new Date(now.getTime() + SESSION_LIFETIME_MILLISECONDS),
      });
      if (session === null) return { kind: "failure", code: "USER_ACCOUNT_RESTRICTED" };
      return {
        kind: "success",
        value: {
          accessToken,
          tokenType: "Bearer",
          expiresAt: session.expiresAt.toISOString(),
          user: { id: session.userId },
        },
      };
    } catch {
      return { kind: "failure", code: "WECHAT_AUTH_UNAVAILABLE" };
    }
  }

  async session(token: string): Promise<WechatAuthResult<SessionResponse>> {
    try {
      const session = await this.store.findSession(hashWechatCredential(token), this.clock.now());
      return session === null
        ? { kind: "failure", code: "UNAUTHENTICATED" }
        : {
            kind: "success",
            value: { expiresAt: session.expiresAt.toISOString(), user: { id: session.userId } },
          };
    } catch {
      return { kind: "failure", code: "WECHAT_AUTH_UNAVAILABLE" };
    }
  }

  async logout(token: string): Promise<WechatAuthResult<undefined>> {
    try {
      await this.store.revokeSession(hashWechatCredential(token), this.clock.now());
      return { kind: "success", value: undefined };
    } catch {
      return { kind: "failure", code: "WECHAT_AUTH_UNAVAILABLE" };
    }
  }
}
