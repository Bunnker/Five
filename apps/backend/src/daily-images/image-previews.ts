import { createHash } from "node:crypto";
import sharp from "sharp";
import type { components } from "@five/api-contract";
import type { PosterAssetStore } from "../poster/poster-asset.store";

export type ImagePreviewVariant = components["schemas"]["PublicImageVariant"];
export type ImagePreviewStore = Pick<PosterAssetStore, "read" | "put">;
export const IMAGE_PREVIEW_STORE = Symbol("IMAGE_PREVIEW_STORE");
const RENDER_VERSION = "v1";
const SPECS = {
  thumbnail: { width: 320, quality: 78 },
  display: { width: 768, quality: 84 },
} as const;
const checksum = (bytes: Buffer) => createHash("sha256").update(bytes).digest("hex");

function key(sourceSha256: string, variant: ImagePreviewVariant): string {
  if (!/^[a-f0-9]{64}$/u.test(sourceSha256)) throw new Error("Invalid image source checksum");
  return `image-preview-${RENDER_VERSION}-${sourceSha256}-${variant}`;
}

/** Only reads a previously prepared private artifact; public requests never encode images. */
export async function readImagePreview(
  store: ImagePreviewStore,
  sourceSha256: string,
  variant: ImagePreviewVariant,
): Promise<Buffer | null> {
  const stem = key(sourceSha256, variant);
  const manifest = await store.read(`${stem}.json`);
  if (!manifest) return null;
  try {
    const metadata: unknown = JSON.parse(manifest.toString("utf8"));
    if (
      typeof metadata !== "object" ||
      metadata === null ||
      !("sourceSha256" in metadata) ||
      metadata.sourceSha256 !== sourceSha256 ||
      !("renderVersion" in metadata) ||
      metadata.renderVersion !== RENDER_VERSION ||
      !("variant" in metadata) ||
      metadata.variant !== variant ||
      !("sha256" in metadata) ||
      typeof metadata.sha256 !== "string"
    )
      return null;
    const bytes = await store.read(`${stem}.jpg`);
    return bytes && checksum(bytes) === metadata.sha256 ? bytes : null;
  } catch {
    return null;
  }
}

/** Run by maintenance/Worker, before clients request a thumbnail or display image. */
export async function prepareImagePreviews(
  store: ImagePreviewStore,
  source: { sha256: string; bytes: Buffer },
): Promise<void> {
  if (checksum(source.bytes) !== source.sha256)
    throw new Error("Image preview source checksum mismatch");
  for (const variant of ["thumbnail", "display"] as const) {
    if (await readImagePreview(store, source.sha256, variant)) continue;
    const spec = SPECS[variant];
    const { data, info } = await sharp(source.bytes, {
      limitInputPixels: 50_000_000,
      failOn: "error",
    })
      .autoOrient()
      .resize({ width: spec.width, withoutEnlargement: true })
      .flatten({ background: "#ffffff" })
      .toColourspace("srgb")
      .jpeg({ quality: spec.quality, mozjpeg: true })
      .toBuffer({ resolveWithObject: true });
    const stem = key(source.sha256, variant);
    await store.put(`${stem}.jpg`, data);
    // The manifest is committed last, so an interrupted write is never served as ready.
    await store.put(
      `${stem}.json`,
      Buffer.from(
        JSON.stringify({
          sourceSha256: source.sha256,
          renderVersion: RENDER_VERSION,
          variant,
          sha256: checksum(data),
          width: info.width,
          height: info.height,
          mediaType: "image/jpeg",
          bytes: data.length,
        }),
      ),
    );
  }
}
