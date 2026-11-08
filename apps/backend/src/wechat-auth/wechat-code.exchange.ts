export const WECHAT_CODE_EXCHANGE = Symbol("WECHAT_CODE_EXCHANGE");

export type WechatExchangeResult =
  { kind: "authenticated"; openId: string } | { kind: "invalid_code" } | { kind: "unavailable" };

export interface WechatCodeExchange {
  readonly appId: string | null;
  exchange(code: string): Promise<WechatExchangeResult>;
}

const CODE_EXCHANGE_URL = "https://api.weixin.qq.com/sns/jscode2session";
const TIMEOUT_MILLISECONDS = 5_000;
const INVALID_CODE_ERRORS = new Set([40029, 40163, 40226]);
const MAX_RESPONSE_BYTES = 16_384;

/** The fixed endpoint and redirect rejection prevent credentials reaching another host. */
export class WechatHttpCodeExchange implements WechatCodeExchange {
  readonly appId: string | null;
  private readonly secret: string | null;

  constructor(
    environment: Record<string, string | undefined>,
    private readonly request: typeof fetch = fetch,
  ) {
    const appId = environment.FIVE_WECHAT_APP_ID?.trim();
    const secret = environment.FIVE_WECHAT_APP_SECRET?.trim();
    this.appId = appId && secret ? appId : null;
    this.secret = appId && secret ? secret : null;
  }

  async exchange(code: string): Promise<WechatExchangeResult> {
    if (this.appId === null || this.secret === null) return { kind: "unavailable" };
    const url = new URL(CODE_EXCHANGE_URL);
    url.search = new URLSearchParams({
      appid: this.appId,
      secret: this.secret,
      js_code: code,
      grant_type: "authorization_code",
    }).toString();
    try {
      const response = await this.request(url, {
        method: "GET",
        redirect: "error",
        signal: AbortSignal.timeout(TIMEOUT_MILLISECONDS),
      });
      if (!response.ok || response.body === null) return { kind: "unavailable" };
      const reader = response.body.getReader();
      const chunks: Uint8Array[] = [];
      let size = 0;
      try {
        for (;;) {
          const chunk = await reader.read();
          if (chunk.done) break;
          size += chunk.value.byteLength;
          if (size > MAX_RESPONSE_BYTES) {
            await reader.cancel();
            return { kind: "unavailable" };
          }
          chunks.push(chunk.value);
        }
      } finally {
        reader.releaseLock();
      }
      const body: unknown = JSON.parse(Buffer.concat(chunks).toString("utf8"));
      if (typeof body !== "object" || body === null || Array.isArray(body)) {
        return { kind: "unavailable" };
      }
      const record = body as Record<string, unknown>;
      if (typeof record.errcode === "number" && record.errcode !== 0) {
        return { kind: INVALID_CODE_ERRORS.has(record.errcode) ? "invalid_code" : "unavailable" };
      }
      if (record.errcode !== undefined && record.errcode !== 0) return { kind: "unavailable" };
      if (typeof record.openid !== "string" || !/^[-_A-Za-z0-9]{1,128}$/u.test(record.openid)) {
        return { kind: "unavailable" };
      }
      // session_key and unionid are intentionally discarded; they confer no application session.
      return { kind: "authenticated", openId: record.openid };
    } catch {
      // Error messages from fetch can contain the URL, AppSecret, or raw upstream response.
      return { kind: "unavailable" };
    }
  }
}
