import { createHash } from "node:crypto";
import { describe, expect, it, vi } from "vitest";
import type COS from "cos-nodejs-sdk-v5";
import {
  CosBinaryImageAssetStore,
  CosObjects,
  CosPosterAssetStore,
  type CosClient,
} from "./cos-asset-stores";
import {
  binaryImageStoreFromEnvironment,
  posterStoreFromEnvironment,
} from "./asset-storage.configuration";
import { LocalBinaryImageAssetStore } from "../daily-images/local-binary-image-asset.store";

function fixture() {
  const files = new Map<string, Buffer>();
  const client: CosClient = {
    getObject: vi.fn(async ({ Key }: COS.GetObjectParams) => {
      const body = files.get(Key);
      if (!body) throw { code: "NoSuchKey" };
      return { Body: body };
    }),
    putObject: vi.fn(async ({ Key, Body }: COS.PutObjectParams) => {
      if (!Buffer.isBuffer(Body)) throw new Error("Buffer required");
      files.set(Key, Buffer.from(Body));
    }),
    deleteObject: vi.fn(async ({ Key }: COS.DeleteObjectParams) => {
      files.delete(Key);
    }),
    getBucket: vi.fn(async () => ({
      Contents: [...files.keys()].map((Key) => ({ Key })),
      IsTruncated: "false",
    })),
  };
  const objects = new CosObjects(client, "five-1234567890", "ap-shanghai");
  return {
    files,
    client,
    objects,
    images: new CosBinaryImageAssetStore(objects),
    posters: new CosPosterAssetStore(objects),
  };
}

describe("COS asset persistence", () => {
  it("retains the existing storage key across process instances and avoids duplicate writes", async () => {
    const { client, objects, images } = fixture();
    const bytes = Buffer.from([0, 255, 1, 128]);
    const sha256 = createHash("sha256").update(bytes).digest("hex");
    const input = { bytes, sha256, extension: "png" as const };
    const { storageKey } = await images.put(input);
    const secondInstance = new CosBinaryImageAssetStore(objects);
    expect(await secondInstance.read(storageKey)).toEqual(bytes);
    expect(await secondInstance.put(input)).toEqual({ storageKey });
    expect(client.putObject).toHaveBeenCalledTimes(1);
    expect(await images.read("../private.key")).toBeNull();
    await expect(images.put({ ...input, sha256: "a".repeat(64) })).rejects.toThrow("checksum");
  });

  it("rejects corrupted stored bytes without overwriting the content-addressed object", async () => {
    const { images, files, client } = fixture();
    const bytes = Buffer.from("image");
    const sha256 = createHash("sha256").update(bytes).digest("hex");
    const input = { bytes, sha256, extension: "jpg" as const };
    const key = `${sha256.slice(0, 2)}/${sha256}.jpg`;
    files.set(`five/daily-images/${key}`, Buffer.from("corrupt"));
    await expect(images.put(input)).rejects.toThrow("checksum");
    expect(client.putObject).not.toHaveBeenCalled();
  });

  it("treats only NoSuchKey as absence and redacts SDK request details", async () => {
    const { objects, client } = fixture();
    expect(await objects.read("missing")).toBeNull();
    for (const code of ["AccessDenied", "NoSuchBucket", "RequestTimeout"]) {
      vi.mocked(client.getObject).mockRejectedValueOnce({ code, message: "secret-signed-url" });
      await expect(objects.read("image")).rejects.toThrow(/^COS asset read failed$/u);
    }
    vi.mocked(client.putObject).mockRejectedValueOnce(new Error("secret-signed-url"));
    await expect(objects.put("image", Buffer.from("x"), "image/png")).rejects.toThrow(
      /^COS asset write failed$/u,
    );
  });

  it("lists every poster page, ignores foreign keys, and deletes only validated keys", async () => {
    const { posters, client } = fixture();
    await posters.put("poster-one.png", Buffer.from("one"));
    expect(await posters.read("poster-one.png")).toEqual(Buffer.from("one"));
    vi.mocked(client.getBucket)
      .mockResolvedValueOnce({
        Contents: [{ Key: "five/posters/poster-one.png" }],
        IsTruncated: "true",
        NextMarker: "five/posters/poster-one.png",
      })
      .mockResolvedValueOnce({
        Contents: [
          { Key: "five/posters/poster-two.png" },
          { Key: "other/private" },
          { Key: "five/posters/../private" },
        ],
        IsTruncated: "false",
      });
    expect(await posters.listKeys()).toEqual(["poster-one.png", "poster-two.png"]);
    expect(client.getBucket).toHaveBeenLastCalledWith(
      expect.objectContaining({ Marker: "five/posters/poster-one.png", Prefix: "five/posters/" }),
    );
    await expect(posters.delete("../private")).rejects.toThrow("Invalid");
    await posters.delete("poster-one.png");
    expect(await posters.read("poster-one.png")).toBeNull();
    expect(client.deleteObject).toHaveBeenCalledTimes(1);
  });

  it("rejects broken pagination instead of looping forever", async () => {
    const { posters, client } = fixture();
    vi.mocked(client.getBucket).mockResolvedValue({
      Contents: [],
      IsTruncated: true,
      NextMarker: "same",
    });
    await expect(posters.listKeys()).rejects.toThrow("did not advance");
    expect(client.getBucket).toHaveBeenCalledTimes(2);
  });

  it("keeps local development unchanged and fails closed on incomplete COS configuration", () => {
    expect(binaryImageStoreFromEnvironment({})).toBeInstanceOf(LocalBinaryImageAssetStore);
    expect(() => binaryImageStoreFromEnvironment({ FIVE_ASSET_STORAGE: "unknown" })).toThrow(
      "local or cos",
    );
    expect(() => posterStoreFromEnvironment({ FIVE_ASSET_STORAGE: "cos" })).toThrow(
      "FIVE_COS_BUCKET",
    );
  });
});
