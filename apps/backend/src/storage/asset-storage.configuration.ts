import { resolve } from "node:path";
import {
  LocalBinaryImageAssetStore,
  type BinaryImageAssetStore,
} from "../daily-images/local-binary-image-asset.store";
import { LocalPosterAssetStore, type PosterAssetStore } from "../poster/poster-asset.store";
import type { ImagePreviewStore } from "../daily-images/image-previews";
import {
  CosBinaryImageAssetStore,
  CosPosterAssetStore,
  cosObjectsFromEnvironment,
} from "./cos-asset-stores";

function storageMode(env: NodeJS.ProcessEnv): "local" | "cos" {
  const mode = env.FIVE_ASSET_STORAGE ?? "local";
  if (mode !== "local" && mode !== "cos")
    throw new Error("FIVE_ASSET_STORAGE must be local or cos");
  return mode;
}

export function binaryImageStoreFromEnvironment(
  env: NodeJS.ProcessEnv = process.env,
): BinaryImageAssetStore {
  return storageMode(env) === "cos"
    ? new CosBinaryImageAssetStore(cosObjectsFromEnvironment(env))
    : new LocalBinaryImageAssetStore(env.FIVE_IMAGE_ASSET_DIR);
}

export function posterStoreFromEnvironment(env: NodeJS.ProcessEnv = process.env): PosterAssetStore {
  return storageMode(env) === "cos"
    ? new CosPosterAssetStore(cosObjectsFromEnvironment(env))
    : new LocalPosterAssetStore(
        env.FIVE_POSTER_ASSET_DIR ?? resolve(process.cwd(), ".five-assets", "posters"),
      );
}

/** Keep the same persistent volume / bucket as posters, but a separate cache namespace. */
export function shareCoverStoreFromEnvironment(
  env: NodeJS.ProcessEnv = process.env,
): PosterAssetStore {
  return storageMode(env) === "cos"
    ? new CosPosterAssetStore(cosObjectsFromEnvironment(env), "five/share-covers/")
    : new LocalPosterAssetStore(
        resolve(
          env.FIVE_POSTER_ASSET_DIR ?? resolve(process.cwd(), ".five-assets", "posters"),
          "share-covers",
        ),
      );
}

export function imagePreviewStoreFromEnvironment(
  env: NodeJS.ProcessEnv = process.env,
): ImagePreviewStore {
  return storageMode(env) === "cos"
    ? new CosPosterAssetStore(cosObjectsFromEnvironment(env), "five/image-previews/")
    : new LocalPosterAssetStore(
        resolve(
          env.FIVE_IMAGE_ASSET_DIR ?? resolve(process.cwd(), ".five-assets", "daily-images"),
          "previews",
        ),
      );
}
