import { createHash } from "node:crypto";
import sharp from "sharp";
import { describe, expect, it, vi } from "vitest";
import { InMemoryContentLifecycleStore } from "../content-lifecycle/in-memory-content-lifecycle.store";
import type { StoredDraftImageAsset } from "./daily-image-asset.store";
import { DailyImageAssetService } from "./daily-image-asset.service";
import type { BinaryImageAssetStore } from "./local-binary-image-asset.store";
import { prepareImagePreviews, readImagePreview, type ImagePreviewStore } from "./image-previews";
import { ImagePreviewWorker } from "./image-preview.worker";

async function fixture() {
  const bytes = await sharp({
    create: { width: 1024, height: 1536, channels: 3, background: "#f0e2c7" },
  })
    .png()
    .toBuffer();
  const sha256 = createHash("sha256").update(bytes).digest("hex");
  const files = new Map<string, Buffer>();
  const put = vi.fn(async (key: string, body: Buffer) => {
    files.set(key, Buffer.from(body));
  });
  const previews: ImagePreviewStore = { put, read: async (key) => files.get(key) ?? null };
  const readOriginal = vi.fn(async () => bytes);
  const originals: BinaryImageAssetStore = {
    read: readOriginal,
    put: async () => ({ storageKey: "original.png" }),
  };
  const candidate: StoredDraftImageAsset = {
    draftId: "draft-preview",
    fortuneDate: "2026-10-13",
    imageSlot: "required_primary",
    selectedForSlot: true,
    reviewLocked: false,
    selectionSource: "manual_upload",
    storageKey: "original.png",
    uploadedAt: "2026-10-13T00:00:00Z",
    asset: {
      assetId: "asset-preview",
      sha256,
      width: 1024,
      height: 1536,
      mediaType: "image/png",
      fileUrl: null,
      altText: "完整穿搭",
      aiLabelStatus: "not_applicable",
      generationMethod: "licensed_upload",
      sourceType: "licensed",
      sourceMaterialReferences: ["license:sample"],
      rightsRecordIds: ["rights-sample"],
      declaredModel: null,
      generatedAt: null,
      promptVersion: null,
      reproductionReference: null,
      manualReview: null,
      reviewStatus: "pending",
      rightsStatus: "pending",
    },
  };
  const store = new InMemoryContentLifecycleStore();
  const readPublic = vi.spyOn(store, "readPublicImageAsset").mockResolvedValue(candidate);
  const images = new DailyImageAssetService(
    store,
    originals,
    { now: () => new Date("2026-10-13T00:00:00Z") },
    undefined,
    null,
    previews,
  );
  return {
    bytes,
    sha256,
    previews,
    files,
    put,
    originals,
    readOriginal,
    readPublic,
    images,
    candidate,
  };
}

describe("后台轻量图与公开读取", () => {
  it("提前生成完整等比JPEG，重复处理不重写原图或派生文件", async () => {
    const f = await fixture();
    await prepareImagePreviews(f.previews, f);
    for (const [variant, width, height] of [
      ["thumbnail", 320, 480],
      ["display", 768, 1152],
    ] as const) {
      const bytes = await readImagePreview(f.previews, f.sha256, variant);
      expect(bytes).not.toBeNull();
      expect(await sharp(bytes!).metadata()).toMatchObject({ format: "jpeg", width, height });
    }
    const writes = f.put.mock.calls.length;
    await prepareImagePreviews(f.previews, f);
    expect(f.put).toHaveBeenCalledTimes(writes);
    expect(await f.images.readPublicAssetBinary("asset-preview")).toEqual({
      bytes: f.bytes,
      mediaType: "image/png",
    });
  });
  it("公开访问不现场转码；未准备时兼容原图，准备后不读取大原图", async () => {
    const f = await fixture();
    expect(await f.images.readPublicAssetBinary("asset-preview", "display")).toEqual({
      bytes: f.bytes,
      mediaType: "image/png",
    });
    expect(f.put).not.toHaveBeenCalled();
    await prepareImagePreviews(f.previews, f);
    f.readOriginal.mockClear();
    expect(await f.images.readPublicAssetBinary("asset-preview", "thumbnail")).toMatchObject({
      mediaType: "image/jpeg",
    });
    expect(f.readOriginal).not.toHaveBeenCalled();
  });
  it("私有缓存不能绕过停用、未开放及读取期间撤回", async () => {
    const f = await fixture();
    await prepareImagePreviews(f.previews, f);
    f.readPublic.mockResolvedValue(null);
    expect(await f.images.readPublicAssetBinary("asset-preview", "display")).toBeNull();
    // Use a real allowed candidate, then revoke it during the private-file read.
    f.readPublic.mockReset().mockResolvedValueOnce(f.candidate).mockResolvedValueOnce(null);
    expect(await f.images.readPublicAssetBinary("asset-preview", "thumbnail")).toBeNull();
  });
  it("派生字节损坏时不用错误图片冒充源文件", async () => {
    const f = await fixture();
    await prepareImagePreviews(f.previews, f);
    for (const key of f.files.keys())
      if (key.endsWith(".jpg")) f.files.set(key, Buffer.from("broken"));
    expect(await readImagePreview(f.previews, f.sha256, "display")).toBeNull();
    expect(await f.images.readPublicAssetBinary("asset-preview", "display")).toEqual({
      bytes: f.bytes,
      mediaType: "image/png",
    });
  });
  it("后台按源文件去重，原始文件缺失/摘要失配不生成", async () => {
    const f = await fixture();
    const worker = new ImagePreviewWorker(
      async () => [
        { sha256: f.sha256, storageKey: "original.png" },
        { sha256: f.sha256, storageKey: "alias.png" },
      ],
      f.originals,
      f.previews,
    );
    expect(await worker.runOne()).toEqual({ prepared: 1, failed: 0 });
    expect(await worker.runOne()).toEqual({ prepared: 0, failed: 0 });
    const broken = new ImagePreviewWorker(
      async () => [{ sha256: "0".repeat(64), storageKey: "wrong.png" }],
      f.originals,
      f.previews,
    );
    expect(await broken.runOne()).toEqual({ prepared: 0, failed: 1 });
  });
});
