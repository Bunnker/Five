import type COS from "cos-nodejs-sdk-v5";
import { describe, expect, it, vi } from "vitest";
import { CloudRunCosClient } from "./cloudrun-cos-client";
import type { CosClient } from "./cos-asset-stores";

const input = { Bucket: "five-1234567890", Region: "ap-shanghai", Key: "test" };
function fixture() {
  let now = 1_000_000;
  const gateway = vi.fn<typeof fetch>().mockImplementation(
    async () =>
      new Response(
        JSON.stringify({
          TmpSecretId: "test-id",
          TmpSecretKey: "test-secret",
          Token: "test-token",
          ExpiredTime: (now + 600_000) / 1000,
        }),
      ),
  );
  const sdk: CosClient = {
    getObject: vi.fn(async () => ({ Body: Buffer.from("image") })),
    putObject: vi.fn(async () => undefined),
    deleteObject: vi.fn(async () => undefined),
    getBucket: vi.fn(async () => ({ Contents: [], IsTruncated: false })),
  };
  const factory = vi.fn<(options: COS.COSOptions) => CosClient>(() => sdk);
  const client = new CloudRunCosClient(gateway, () => now, factory);
  return {
    client,
    gateway,
    factory,
    sdk,
    advance: (ms: number) => {
      now += ms;
    },
  };
}

describe("CloudRun temporary COS credentials", () => {
  it("shares refreshes across concurrent requests, caches, then refreshes before expiry", async () => {
    const f = fixture();
    await Promise.all([
      f.client.getObject(input),
      f.client.getBucket(input),
      f.client.putObject({ ...input, Body: Buffer.from("x") }),
    ]);
    expect(f.gateway).toHaveBeenCalledTimes(1);
    expect(f.factory).toHaveBeenLastCalledWith(
      expect.objectContaining({
        SecretId: "test-id",
        SecurityToken: "test-token",
        Protocol: "https:",
      }),
    );
    await f.client.deleteObject(input);
    expect(f.gateway).toHaveBeenCalledTimes(1);
    f.advance(550_000);
    await f.client.getObject(input);
    expect(f.gateway).toHaveBeenCalledTimes(2);
    expect(f.gateway).toHaveBeenLastCalledWith(
      "http://api.weixin.qq.com/_/cos/getauth",
      expect.objectContaining({
        method: "GET",
        redirect: "error",
        signal: expect.any(AbortSignal),
      }),
    );
  });

  it("fails closed on denied or expired credentials and can recover on a later request", async () => {
    const f = fixture();
    f.gateway.mockResolvedValueOnce(new Response("private-response", { status: 403 }));
    await expect(f.client.getObject(input)).rejects.toThrow(
      /^WeChat CloudRun COS authorization unavailable$/u,
    );
    expect(f.sdk.getObject).not.toHaveBeenCalled();
    f.gateway.mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          TmpSecretId: "id",
          TmpSecretKey: "secret",
          Token: "token",
          ExpiredTime: 1001,
        }),
      ),
    );
    await expect(f.client.getObject(input)).rejects.toThrow("authorization unavailable");
    await expect(f.client.getObject(input)).resolves.toEqual({ Body: Buffer.from("image") });
  });

  it("does not return stale credentials or expose gateway errors after refresh fails", async () => {
    const f = fixture();
    await f.client.getObject(input);
    f.advance(610_000);
    f.gateway.mockRejectedValueOnce(new Error("secret gateway diagnostic"));
    await expect(f.client.getObject(input)).rejects.toThrow(
      /^WeChat CloudRun COS authorization unavailable$/u,
    );
    expect(f.sdk.getObject).toHaveBeenCalledTimes(1);
  });
});
