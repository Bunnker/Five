import COS from "cos-nodejs-sdk-v5";
import { SystemClock } from "../request-context/system-clock";
import type { CosClient } from "./cos-asset-stores";

const AUTH_URL = "http://api.weixin.qq.com/_/cos/getauth";
const REFRESH_MARGIN_MS = 60_000;

// This endpoint is supplied by WeChat's in-container Open API service, not a public STS URL.
// Do not accept a user-configured endpoint or persist these temporary credentials.
export class CloudRunCosClient implements CosClient {
  private cached: { client: CosClient; expiresAt: number } | undefined;
  private pending: Promise<CosClient> | undefined;

  constructor(
    private readonly fetcher: typeof fetch = fetch,
    private readonly now: () => number = () => new SystemClock().now().getTime(),
    private readonly createClient: (options: COS.COSOptions) => CosClient = (options) =>
      new COS(options),
  ) {}

  private client(): Promise<CosClient> {
    if (this.cached && this.cached.expiresAt - REFRESH_MARGIN_MS > this.now()) {
      return Promise.resolve(this.cached.client);
    }
    if (!this.pending) {
      this.pending = this.refresh().finally(() => {
        this.pending = undefined;
      });
    }
    return this.pending;
  }

  private async refresh(): Promise<CosClient> {
    try {
      const response = await this.fetcher(AUTH_URL, {
        method: "GET",
        redirect: "error",
        signal: AbortSignal.timeout(5_000),
      });
      if (!response.ok) throw new Error("Credential service unavailable");
      const data: unknown = await response.json();
      if (typeof data !== "object" || data === null) throw new Error("Invalid credentials");
      const fields = data as Record<string, unknown>;
      const secretId = fields.TmpSecretId,
        secretKey = fields.TmpSecretKey,
        token = fields.Token;
      const expiresAt = Number(fields.ExpiredTime) * 1000;
      if (
        typeof secretId !== "string" ||
        !secretId ||
        typeof secretKey !== "string" ||
        !secretKey ||
        typeof token !== "string" ||
        !token ||
        !Number.isFinite(expiresAt) ||
        expiresAt - REFRESH_MARGIN_MS <= this.now()
      )
        throw new Error("Invalid or expired credentials");
      const client = this.createClient({
        SecretId: secretId,
        SecretKey: secretKey,
        SecurityToken: token,
        Protocol: "https:",
        Timeout: 15_000,
      });
      this.cached = { client, expiresAt };
      return client;
    } catch {
      // Neither gateway bodies nor SDK options are safe to propagate to logs.
      throw new Error("WeChat CloudRun COS authorization unavailable");
    }
  }

  async getObject(input: COS.GetObjectParams): Promise<{ Body: unknown }> {
    return (await this.client()).getObject(input);
  }
  async putObject(input: COS.PutObjectParams): Promise<unknown> {
    return (await this.client()).putObject(input);
  }
  async deleteObject(input: COS.DeleteObjectParams): Promise<unknown> {
    return (await this.client()).deleteObject(input);
  }
  async getBucket(input: COS.GetBucketParams): ReturnType<CosClient["getBucket"]> {
    return (await this.client()).getBucket(input);
  }
}
