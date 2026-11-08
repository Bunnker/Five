import { createHash } from "node:crypto";
import sharp from "sharp";
import { isFortuneDate } from "../today/public-route-params";
import { SHARE_COVER_TEMPLATE } from "./share-cover-renderer";

export type ShareAudience = "women" | "men";

export function posterScene(date: string, version: string, audience?: ShareAudience): string {
  return `${date.replaceAll("-", "")}.${createHash("sha256")
    .update(JSON.stringify([date, version]))
    .digest("hex")
    .slice(0, 20)}${audience === undefined ? "" : audience === "women" ? "w" : "m"}`;
}
export function posterSceneDate(scene: string): string | null {
  if (!/^[0-9]{8}\.[a-f0-9]{20}[wm]?$/.test(scene)) return null;
  const date = `${scene.slice(0, 4)}-${scene.slice(4, 6)}-${scene.slice(6, 8)}`;
  return isFortuneDate(date) ? date : null;
}
export function posterSceneAudience(scene: string): ShareAudience | undefined {
  return scene.length === 30 ? (scene.endsWith("w") ? "women" : "men") : undefined;
}
export function miniPosterKey(
  date: string,
  version: string,
  scope: string,
  audience?: ShareAudience,
): string {
  const hash = createHash("sha256")
    .update(
      JSON.stringify([
        SHARE_COVER_TEMPLATE,
        version,
        scope,
        ...(audience === undefined ? [] : [audience]),
      ]),
    )
    .digest("hex");
  return `cover-${date}-${hash}-poster.png`;
}
export function miniCodeKey(
  date: string,
  version: string,
  scope: string,
  audience?: ShareAudience,
): string {
  return `mini-code-${scope}-${posterScene(date, version, audience)}.png`;
}
export interface MiniProgramCodeProvider {
  readonly scope: string;
  generate(scene: string): Promise<Buffer>;
}

async function boundedBody(response: Response, max: number): Promise<Buffer> {
  if (!response.ok || !response.body) throw new Error("WeChat code unavailable");
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  try {
    while (true) {
      const result = await reader.read();
      if (result.done) break;
      size += result.value.byteLength;
      if (size > max) throw new Error("WeChat response exceeds limit");
      chunks.push(result.value);
    }
    return Buffer.concat(chunks);
  } finally {
    await reader.cancel();
  }
}

/** Credentials stay in this fixed-host adapter and never enter a poster, URL or log. */
export class WechatMiniProgramCode implements MiniProgramCodeProvider {
  readonly scope: string;
  private token?: { value: string; until: number };
  private tokenRequest?: Promise<string>;
  constructor(
    private readonly appId: string,
    private readonly secret: string,
    private readonly environment: "release" | "trial" | "develop" = "release",
    private readonly request: typeof fetch = fetch,
  ) {
    this.scope = createHash("sha256")
      .update(JSON.stringify([appId, environment]))
      .digest("hex")
      .slice(0, 20);
  }
  private async accessToken(): Promise<string> {
    if (this.token && performance.now() < this.token.until) return this.token.value;
    if (this.tokenRequest) return this.tokenRequest;
    this.tokenRequest = (async () => {
      const response = await this.request("https://api.weixin.qq.com/cgi-bin/stable_token", {
        method: "POST",
        redirect: "error",
        signal: AbortSignal.timeout(8000),
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          grant_type: "client_credential",
          appid: this.appId,
          secret: this.secret,
        }),
      });
      const data: unknown = JSON.parse((await boundedBody(response, 16 * 1024)).toString("utf8"));
      if (
        !data ||
        typeof data !== "object" ||
        !("access_token" in data) ||
        typeof data.access_token !== "string" ||
        !data.access_token ||
        !("expires_in" in data) ||
        typeof data.expires_in !== "number" ||
        !Number.isFinite(data.expires_in) ||
        data.expires_in <= 60
      )
        throw new Error("WeChat token unavailable");
      this.token = {
        value: data.access_token,
        until: performance.now() + (Math.min(data.expires_in, 7200) - 60) * 1000,
      };
      return data.access_token;
    })();
    try {
      return await this.tokenRequest;
    } finally {
      this.tokenRequest = undefined;
    }
  }
  async generate(scene: string): Promise<Buffer> {
    if (!posterSceneDate(scene)) throw new Error("Invalid mini-program scene");
    // Only token-expiry errors retry once; other upstream failures wait for a later Worker cycle.
    for (let attempt = 0; attempt < 2; attempt++) {
      const token = await this.accessToken();
      const response = await this.request(
        `https://api.weixin.qq.com/wxa/getwxacodeunlimit?access_token=${encodeURIComponent(token)}`,
        {
          method: "POST",
          redirect: "error",
          signal: AbortSignal.timeout(10000),
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            scene,
            page: "pages/today/index",
            check_path: true,
            env_version: this.environment,
            width: 430,
            auto_color: false,
            line_color: { r: 51, g: 61, b: 52 },
            is_hyaline: false,
          }),
        },
      );
      const bytes = await boundedBody(response, 2 * 1024 * 1024);
      if (response.headers.get("content-type")?.includes("json")) {
        const error: unknown = JSON.parse(bytes.toString("utf8"));
        if (
          attempt === 0 &&
          error &&
          typeof error === "object" &&
          "errcode" in error &&
          [40001, 40014, 42001].includes(Number(error.errcode))
        ) {
          this.token = undefined;
          continue;
        }
        throw new Error("WeChat code unavailable");
      }
      const meta = await sharp(bytes, { limitInputPixels: 1280 * 1280 }).metadata();
      if (
        !meta.width ||
        meta.width < 280 ||
        meta.width !== meta.height ||
        !["png", "jpeg"].includes(meta.format ?? "")
      )
        throw new Error("Invalid WeChat code image");
      return sharp(bytes).png().toBuffer();
    }
    throw new Error("WeChat code unavailable");
  }
}
export function miniCodeProviderFromEnvironment(): MiniProgramCodeProvider | undefined {
  const appId = process.env.FIVE_WECHAT_APP_ID?.trim();
  const secret = process.env.FIVE_WECHAT_APP_SECRET?.trim();
  if (!appId || !secret) return undefined;
  const environment = process.env.FIVE_WECHAT_CODE_ENV_VERSION ?? "release";
  if (environment !== "release" && environment !== "trial" && environment !== "develop")
    throw new Error("Invalid mini-program code environment");
  return new WechatMiniProgramCode(appId, secret, environment);
}
