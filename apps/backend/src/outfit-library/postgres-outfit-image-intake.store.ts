import type { Pool } from "pg";
import { isAdminImageAsset } from "@five/api-contract/runtime";
import type { OutfitImageIntakeStore } from "./outfit-image-intake";
import { isOutfitSchema } from "./outfit-library.validation";

export class PostgresOutfitImageIntakeStore implements OutfitImageIntakeStore {
  constructor(private readonly pool: Pool) {}

  async save(
    input: Parameters<OutfitImageIntakeStore["save"]>[0],
  ): ReturnType<OutfitImageIntakeStore["save"]> {
    const client = await this.pool.connect();
    try {
      await client.query("BEGIN");
      await client.query("SELECT pg_advisory_xact_lock(hashtextextended($1,0))", [
        `library-image-intake:${input.context.actorId}:${input.context.idempotencyKey}`,
      ]);
      const prior = (
        await client.query<{ request_hash: string; response_json: unknown }>(
          "SELECT request_hash,response_json FROM library_image_intakes WHERE actor_id=$1 AND idempotency_key=$2",
          [input.context.actorId, input.context.idempotencyKey],
        )
      ).rows[0];
      if (prior) {
        await client.query("COMMIT");
        if (prior.request_hash !== input.requestHash) return { kind: "idempotency_conflict" };
        if (!isOutfitSchema("OutfitImageUploadResult", prior.response_json))
          throw new Error("Stored image intake receipt violates its contract");
        return { kind: "ok", value: prior.response_json };
      }
      await client.query("SELECT pg_advisory_xact_lock(hashtextextended($1,0))", [
        `library-image-sha:${input.asset.sha256}`,
      ]);
      const existing = (
        await client.query<{ asset_json: unknown }>(
          "SELECT asset_json FROM daily_image_assets WHERE sha256=$1 ORDER BY uploaded_at,asset_id LIMIT 1",
          [input.asset.sha256],
        )
      ).rows[0];
      const asset = existing?.asset_json ?? input.asset;
      if (!isAdminImageAsset(asset)) throw new Error("Stored image asset violates its contract");
      if (asset.sha256 !== input.asset.sha256)
        throw new Error("Stored image checksum does not match its identity");
      if (!existing)
        await client.query(
          "INSERT INTO daily_image_assets(asset_id,storage_key,sha256,asset_json,uploaded_at) VALUES($1,$2,$3,$4::jsonb,$5)",
          [
            asset.assetId,
            input.storageKey,
            asset.sha256,
            JSON.stringify(asset),
            input.context.occurredAt,
          ],
        );
      const value = {
        asset,
        reused: existing !== undefined,
        previewUrl: `/admin/api/v1/image-assets/${encodeURIComponent(asset.assetId)}/preview`,
      };
      if (!isOutfitSchema("OutfitImageUploadResult", value))
        throw new Error("Image intake result violates its contract");
      await client.query(
        `INSERT INTO library_image_intakes(actor_id,idempotency_key,request_hash,asset_id,request_metadata,response_json,request_id,occurred_at)
        VALUES($1,$2,$3,$4,$5::jsonb,$6::jsonb,$7,$8)`,
        [
          input.context.actorId,
          input.context.idempotencyKey,
          input.requestHash,
          asset.assetId,
          JSON.stringify(input.metadata),
          JSON.stringify(value),
          input.context.requestId,
          input.context.occurredAt,
        ],
      );
      await client.query("COMMIT");
      return { kind: "ok", value };
    } catch (error) {
      await client.query("ROLLBACK").catch(() => undefined);
      throw error;
    } finally {
      client.release();
    }
  }
}
