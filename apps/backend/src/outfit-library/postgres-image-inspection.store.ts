import { randomUUID } from "node:crypto";
import type { Pool, PoolClient } from "pg";
import type { components } from "@five/api-contract";
import { isAdminImageAsset } from "@five/api-contract/runtime";
import {
  createImageInspection,
  imageInspectionEtag,
  type ImageInspection,
  type ImageInspectionRequest,
  type ImageInspectionStore,
} from "./image-inspection";
import { isOutfitSchema } from "./outfit-library.validation";
import { markImageInspectionReservations } from "./postgres-outfit-lifecycle";
import { outfitHash } from "./outfit-library.rules";
import type { LibraryResult, LibraryWriteContext } from "./outfit-library.types";

type History = components["schemas"]["OutfitImageInspectionHistory"];
type Page = { limit: number; before?: number };

function inspection(value: unknown): ImageInspection {
  if (!isOutfitSchema("OutfitImageInspection", value))
    throw new Error("Stored inspection violates its contract");
  return value;
}

export class PostgresImageInspectionStore implements ImageInspectionStore {
  constructor(private readonly pool: Pool) {}

  private async source(client: PoolClient, assetId: string, lock = false) {
    const row = (
      await client.query<{ asset_json: unknown }>(
        `SELECT asset_json FROM daily_image_assets WHERE asset_id=$1 ${lock ? "FOR UPDATE" : ""}`,
        [assetId],
      )
    ).rows[0];
    if (!row) return null;
    if (!isAdminImageAsset(row.asset_json)) throw new Error("Stored inspection source is invalid");
    return row.asset_json;
  }
  private async latest(client: PoolClient, assetId: string) {
    const row = (
      await client.query<{ inspection_json: unknown }>(
        "SELECT inspection_json FROM image_asset_inspections WHERE asset_id=$1 ORDER BY revision DESC LIMIT 1",
        [assetId],
      )
    ).rows[0];
    return row ? inspection(row.inspection_json) : null;
  }
  async read(assetId: string, page: Page): Promise<LibraryResult<History>> {
    const client = await this.pool.connect();
    try {
      await client.query("BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY");
      const source = await this.source(client, assetId);
      if (!source) {
        await client.query("COMMIT");
        return { kind: "not_found" };
      }
      const latest = await this.latest(client, assetId);
      const rows = (
        await client.query<{ inspection_json: unknown }>(
          "SELECT inspection_json FROM image_asset_inspections WHERE asset_id=$1 AND ($2::bigint IS NULL OR revision<$2) ORDER BY revision DESC LIMIT $3",
          [assetId, page.before ?? null, page.limit + 1],
        )
      ).rows.map((row) => inspection(row.inspection_json));
      const items = rows.slice(0, page.limit);
      const value: History = {
        assetId,
        source,
        revision: latest?.revision ?? 0,
        latest,
        items,
        nextCursor: rows.length > page.limit ? String(items.at(-1)!.revision) : null,
      };
      await client.query("COMMIT");
      return {
        kind: "ok",
        value,
        etag: imageInspectionEtag(source, value.revision),
        created: false,
      };
    } catch (error) {
      await client.query("ROLLBACK").catch(() => undefined);
      throw error;
    } finally {
      client.release();
    }
  }
  async append(
    assetId: string,
    review: ImageInspectionRequest,
    context: LibraryWriteContext,
  ): Promise<LibraryResult<ImageInspection>> {
    const client = await this.pool.connect();
    const requestHash = outfitHash({ assetId, review, ifMatch: context.ifMatch });
    try {
      await client.query("BEGIN");
      const source = await this.source(client, assetId, true);
      if (!source) {
        await client.query("COMMIT");
        return { kind: "not_found" };
      }
      const prior = (
        await client.query<{
          request_hash: string;
          response_etag: string;
          inspection_json: unknown;
        }>(
          `SELECT request.request_hash,request.response_etag,inspection.inspection_json FROM image_asset_inspection_requests request
        JOIN image_asset_inspections inspection ON inspection.inspection_id=request.inspection_id
        WHERE request.actor_id=$1 AND request.asset_id=$2 AND request.idempotency_key=$3`,
          [context.actorId, assetId, context.idempotencyKey],
        )
      ).rows[0];
      if (prior) {
        await client.query("COMMIT");
        return prior.request_hash === requestHash
          ? {
              kind: "ok",
              value: inspection(prior.inspection_json),
              etag: prior.response_etag,
              created: false,
            }
          : { kind: "idempotency_conflict" };
      }
      const latest = await this.latest(client, assetId);
      const revision = latest?.revision ?? 0;
      const currentEtag = imageInspectionEtag(source, revision);
      if (context.ifMatch !== currentEtag) {
        await client.query("COMMIT");
        return { kind: "revision_mismatch", etag: currentEtag };
      }
      if (revision === Number.MAX_SAFE_INTEGER) {
        await client.query("COMMIT");
        return { kind: "invalid_state", message: "检查修订已达到上限。" };
      }
      const value = createImageInspection({
        source,
        review,
        revision: revision + 1,
        inspectionId: `inspection-${randomUUID()}`,
        actorId: context.actorId,
        recordedAt: context.occurredAt,
      });
      if ("message" in value) {
        await client.query("COMMIT");
        return { kind: "invalid_argument", message: value.message };
      }
      const etag = imageInspectionEtag(source, value.revision);
      await client.query(
        `INSERT INTO image_asset_inspections(asset_id,revision,inspection_id,inspection_json,actor_id,request_id,recorded_at)
        VALUES($1,$2,$3,$4::jsonb,$5,$6,$7)`,
        [
          assetId,
          value.revision,
          value.inspectionId,
          JSON.stringify(value),
          context.actorId,
          context.requestId,
          context.occurredAt,
        ],
      );
      await client.query(
        `INSERT INTO image_asset_inspection_requests(actor_id,asset_id,idempotency_key,request_hash,inspection_id,response_etag)
        VALUES($1,$2,$3,$4,$5,$6)`,
        [context.actorId, assetId, context.idempotencyKey, requestHash, value.inspectionId, etag],
      );
      await markImageInspectionReservations(client, value, context.requestId);
      await client.query("COMMIT");
      return { kind: "ok", value, etag, created: false };
    } catch (error) {
      await client.query("ROLLBACK").catch(() => undefined);
      throw error;
    } finally {
      client.release();
    }
  }
}
