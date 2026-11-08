import { createHash } from "node:crypto";
import COS from "cos-nodejs-sdk-v5";
import { CloudRunCosClient } from "./cloudrun-cos-client";

import type { BinaryImageAssetStore } from "../daily-images/local-binary-image-asset.store";
import type { PosterAssetStore } from "../poster/poster-asset.store";

export interface CosClient {
  getObject(input: COS.GetObjectParams): Promise<{ Body: unknown }>;
  putObject(input: COS.PutObjectParams): Promise<unknown>;
  deleteObject(input: COS.DeleteObjectParams): Promise<unknown>;
  getBucket(input: COS.GetBucketParams): Promise<{
    Contents: { Key: string }[];
    IsTruncated: boolean | string;
    NextMarker?: string;
  }>;
}

const IMAGE_KEY = /^[0-9a-f]{2}\/[0-9a-f]{64}\.(?:avif|jpg|png|webp)$/u;
const POSTER_KEY = /^[a-zA-Z0-9][a-zA-Z0-9._-]{0,199}$/u;
const sha256 = (body: Buffer): string => createHash("sha256").update(body).digest("hex");

function safePosterKey(key: string): void {
  if (!POSTER_KEY.test(key) || key.includes("..")) throw new RangeError("Invalid poster asset key");
}

// Only an absent object is a cache miss. Permission, credential and bucket errors must fail.
function isMissingObject(error: unknown): boolean {
  return (
    typeof error === "object" && error !== null && "code" in error && error.code === "NoSuchKey"
  );
}

export class CosObjects {
  constructor(
    private readonly client: CosClient,
    private readonly bucket: string,
    private readonly region: string,
  ) {}

  async read(key: string): Promise<Buffer | null> {
    try {
      const result = await this.client.getObject({
        Bucket: this.bucket,
        Region: this.region,
        Key: key,
      });
      if (!Buffer.isBuffer(result.Body)) throw new Error("Unexpected COS response");
      return result.Body;
    } catch (error) {
      if (isMissingObject(error)) return null;
      // SDK errors may include signed request details. Do not propagate them to HTTP/worker logs.
      // eslint-disable-next-line preserve-caught-error -- The SDK cause can contain credentials.
      throw new Error("COS asset read failed");
    }
  }

  async put(key: string, body: Buffer, contentType: string): Promise<void> {
    try {
      await this.client.putObject({
        Bucket: this.bucket,
        Region: this.region,
        Key: key,
        Body: body,
        ContentType: contentType,
      });
    } catch {
      throw new Error("COS asset write failed");
    }
  }

  async delete(key: string): Promise<void> {
    try {
      await this.client.deleteObject({ Bucket: this.bucket, Region: this.region, Key: key });
    } catch (error) {
      // eslint-disable-next-line preserve-caught-error -- The SDK cause can contain credentials.
      if (!isMissingObject(error)) throw new Error("COS asset delete failed");
    }
  }

  async list(prefix: string): Promise<string[]> {
    const keys: string[] = [];
    let marker: string | undefined;
    for (;;) {
      const page = await this.client
        .getBucket({
          Bucket: this.bucket,
          Region: this.region,
          Prefix: prefix,
          Marker: marker,
          MaxKeys: 1000,
        })
        .catch(() => {
          throw new Error("COS asset listing failed");
        });
      keys.push(
        ...page.Contents.filter((item) => item.Key.startsWith(prefix)).map((item) =>
          item.Key.slice(prefix.length),
        ),
      );
      if (page.IsTruncated !== true && page.IsTruncated !== "true") return keys;
      if (!page.NextMarker || (marker !== undefined && page.NextMarker <= marker)) {
        throw new Error("COS listing did not advance");
      }
      marker = page.NextMarker;
    }
  }
}

export class CosBinaryImageAssetStore implements BinaryImageAssetStore {
  constructor(private readonly objects: CosObjects) {}

  async put(input: Parameters<BinaryImageAssetStore["put"]>[0]): Promise<{ storageKey: string }> {
    if (!/^[0-9a-f]{64}$/u.test(input.sha256) || sha256(input.bytes) !== input.sha256) {
      throw new Error("Binary image checksum mismatch");
    }
    const storageKey = `${input.sha256.slice(0, 2)}/${input.sha256}.${input.extension}`;
    if (!IMAGE_KEY.test(storageKey)) throw new Error("Invalid image storage key");
    if ((await this.read(storageKey)) === null) {
      await this.objects.put(
        `five/daily-images/${storageKey}`,
        input.bytes,
        input.extension === "jpg" ? "image/jpeg" : `image/${input.extension}`,
      );
    }
    return { storageKey };
  }

  async read(storageKey: string): Promise<Buffer | null> {
    if (!IMAGE_KEY.test(storageKey) || storageKey.slice(0, 2) !== storageKey.slice(3, 5))
      return null;
    const body = await this.objects.read(`five/daily-images/${storageKey}`);
    if (body !== null && sha256(body) !== storageKey.slice(3, 67)) {
      throw new Error("Stored image checksum mismatch");
    }
    return body;
  }
}

export class CosPosterAssetStore implements PosterAssetStore {
  constructor(
    private readonly objects: CosObjects,
    private readonly prefix = "five/posters/",
  ) {}
  async put(key: string, body: Buffer): Promise<void> {
    safePosterKey(key);
    await this.objects.put(
      `${this.prefix}${key}`,
      body,
      key.endsWith(".svg")
        ? "image/svg+xml"
        : key.endsWith(".jpg")
          ? "image/jpeg"
          : key.endsWith(".json")
            ? "application/json"
            : "image/png",
    );
  }
  async read(key: string): Promise<Buffer | null> {
    safePosterKey(key);
    return this.objects.read(`${this.prefix}${key}`);
  }
  async delete(key: string): Promise<void> {
    safePosterKey(key);
    await this.objects.delete(`${this.prefix}${key}`);
  }
  async listKeys(): Promise<string[]> {
    return (await this.objects.list(this.prefix))
      .filter((key) => POSTER_KEY.test(key) && !key.includes(".."))
      .sort();
  }
}

export function cosObjectsFromEnvironment(env: NodeJS.ProcessEnv): CosObjects {
  const required = (name: string): string => {
    const value = env[name]?.trim();
    if (!value) throw new Error(`${name} is required for COS storage`);
    return value;
  };
  const bucket = required("FIVE_COS_BUCKET");
  const region = required("FIVE_COS_REGION");
  if (!/^[a-z0-9][a-z0-9-]*-\d+$/u.test(bucket) || !/^[a-z]+-[a-z]+(?:-\d+)?$/u.test(region)) {
    throw new Error("COS bucket or region format is invalid");
  }
  const authentication = env.FIVE_COS_AUTH ?? "static";
  if (authentication === "cloudrun") {
    return new CosObjects(new CloudRunCosClient(), bucket, region);
  }
  if (authentication !== "static") throw new Error("FIVE_COS_AUTH must be static or cloudrun");
  return new CosObjects(
    new COS({
      SecretId: required("FIVE_COS_SECRET_ID"),
      SecretKey: required("FIVE_COS_SECRET_KEY"),
      SecurityToken: env.FIVE_COS_SECURITY_TOKEN || undefined,
      Protocol: "https:",
      Timeout: 15_000,
    }),
    bucket,
    region,
  );
}
