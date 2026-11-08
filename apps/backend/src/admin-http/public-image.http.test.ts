import "reflect-metadata";
import { Module } from "@nestjs/common";
import { NestFactory } from "@nestjs/core";
import { FastifyAdapter, type NestFastifyApplication } from "@nestjs/platform-fastify";
import sharp from "sharp";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { DAILY_IMAGE_ASSET_SERVICE } from "./admin-http.providers";
import { PublicImageController } from "./public-image.controller";

const read = vi.fn<
  (
    assetId: string,
    variant?: string,
  ) => Promise<{
    bytes: Buffer;
    mediaType: string;
  } | null>
>();
@Module({
  controllers: [PublicImageController],
  providers: [{ provide: DAILY_IMAGE_ASSET_SERVICE, useValue: { readPublicAssetBinary: read } }],
})
class ImageHttpTestModule {}

describe("受控原图与轻量图片 HTTP", () => {
  let app: NestFastifyApplication;
  let original: Buffer;
  let thumbnail: Buffer;
  let display: Buffer;
  beforeAll(async () => {
    original = await sharp({
      create: { width: 1024, height: 1536, channels: 3, background: "#dbcdb9" },
    })
      .png()
      .toBuffer();
    thumbnail = await sharp(original).resize(320).jpeg().toBuffer();
    display = await sharp(original).resize(768).jpeg().toBuffer();
    app = await NestFactory.create<NestFastifyApplication>(
      ImageHttpTestModule,
      new FastifyAdapter(),
      { logger: false },
    );
    await app.init();
  });
  afterAll(async () => {
    await app.close();
  });
  beforeEach(() => {
    read.mockReset();
    read.mockImplementation(async (_id, variant) => ({
      bytes: variant === "thumbnail" ? thumbnail : variant === "display" ? display : original,
      mediaType: variant ? "image/jpeg" : "image/png",
    }));
  });
  it.each([
    ["thumbnail", 320, 480],
    ["display", 768, 1152],
  ])("%s 通过同一公开入口返回完整等比小图", async (variant, width, height) => {
    const response = await app.inject({
      url: `/api/v1/image-assets/asset-photo?variant=${variant}`,
    });
    expect(response.statusCode).toBe(200);
    expect(response.headers["content-type"]).toContain("image/jpeg");
    expect(await sharp(response.rawPayload).metadata()).toMatchObject({ width, height });
    expect(response.rawPayload.length).toBeLessThan(
      variant === "thumbnail" ? 100 * 1024 : 350 * 1024,
    );
    expect(response.headers["cache-control"]).toBe(
      "public, max-age=0, s-maxage=60, must-revalidate",
    );
  });
  it("默认原图字节不变", async () => {
    const response = await app.inject({ url: "/api/v1/image-assets/asset-photo" });
    expect(response.statusCode).toBe(200);
    expect(response.rawPayload).toEqual(original);
  });
  it("拒绝不受支持及重复的规格", async () => {
    for (const query of ["variant=huge", "variant=thumbnail&variant=display"]) {
      const response = await app.inject({ url: `/api/v1/image-assets/asset-photo?${query}` });
      expect(response.statusCode).toBe(400);
      expect(response.headers["cache-control"]).toBe("no-store");
      expect(response.json().error.code).toBe("INVALID_ARGUMENT");
    }
    expect(read).not.toHaveBeenCalled();
  });
  it("图片不可公开时所有规格都返回404", async () => {
    read.mockResolvedValue(null);
    for (const query of ["", "?variant=thumbnail", "?variant=display"]) {
      const response = await app.inject({ url: `/api/v1/image-assets/asset-photo${query}` });
      expect(response.statusCode).toBe(404);
      expect(response.headers["cache-control"]).toBe("no-store");
    }
  });
});
