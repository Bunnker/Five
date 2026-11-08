import { Module } from "@nestjs/common";
import type { Pool } from "pg";
import { DatabaseModule } from "../database/database.module";
import { DATABASE_POOL } from "../database/postgres-pool";
import {
  binaryImageStoreFromEnvironment,
  imagePreviewStoreFromEnvironment,
} from "../storage/asset-storage.configuration";
import type { BinaryImageAssetStore } from "./local-binary-image-asset.store";
import { IMAGE_PREVIEW_STORE, type ImagePreviewStore } from "./image-previews";
import { ImagePreviewWorker } from "./image-preview.worker";

const ORIGINALS = Symbol("IMAGE_PREVIEW_ORIGINALS");
@Module({
  imports: [DatabaseModule],
  exports: [IMAGE_PREVIEW_STORE, ImagePreviewWorker],
  providers: [
    { provide: IMAGE_PREVIEW_STORE, useFactory: () => imagePreviewStoreFromEnvironment() },
    { provide: ORIGINALS, useFactory: () => binaryImageStoreFromEnvironment() },
    {
      provide: ImagePreviewWorker,
      inject: [DATABASE_POOL, ORIGINALS, IMAGE_PREVIEW_STORE],
      useFactory: (pool: Pool, originals: BinaryImageAssetStore, previews: ImagePreviewStore) =>
        new ImagePreviewWorker(
          async () => {
            const result = await pool.query<{ sha256: string; storage_key: string }>(
              "SELECT DISTINCT ON (sha256) sha256, storage_key FROM daily_image_assets ORDER BY sha256, asset_id",
            );
            return result.rows.map((row) => ({ sha256: row.sha256, storageKey: row.storage_key }));
          },
          originals,
          previews,
        ),
    },
  ],
})
export class ImagePreviewModule {}
