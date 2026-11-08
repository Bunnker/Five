export const WECHAT_AUTH_STORE = Symbol("WECHAT_AUTH_STORE");

export interface WechatSessionRecord {
  userId: string;
  expiresAt: Date;
}

export interface CreateWechatSessionInput {
  appId: string;
  openId: string;
  userId: string;
  tokenHash: string;
  createdAt: Date;
  expiresAt: Date;
}

/** Every method persists atomically; callers never store raw session tokens or WeChat session_key. */
export interface WechatAuthStore {
  claimLoginCode(appId: string, codeHash: string, now: Date, expiresAt: Date): Promise<boolean>;
  createSession(input: CreateWechatSessionInput): Promise<WechatSessionRecord | null>;
  findSession(tokenHash: string, now: Date): Promise<WechatSessionRecord | null>;
  revokeSession(tokenHash: string, now: Date): Promise<void>;
}
