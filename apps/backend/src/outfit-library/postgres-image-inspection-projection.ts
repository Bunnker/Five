import { lockImageFileAliases } from "../daily-images/postgres-image-withdrawals";
import type { Pool, PoolClient } from "pg";
import type { components } from "@five/api-contract";
import { isAdminImageAsset } from "@five/api-contract/runtime";
import { projectImageInspection } from "./image-inspection";
import { isOutfitSchema } from "./outfit-library.validation";
import { isFreshOutfitGenerationUsable } from "./outfit-library.rules";

type Reader = Pool | PoolClient;
type AssetRow = { asset_id: string; asset_json: unknown; review_locked?: boolean };

async function available(reader: Reader): Promise<boolean> {
  return (
    (
      await reader.query<{ present: boolean }>(
        "SELECT to_regclass('image_asset_inspections') IS NOT NULL AS present",
      )
    ).rows[0]?.present === true
  );
}

/** One batch projection for new working reads. Frozen image sets never call this. */
export async function withCurrentImageInspections<T extends AssetRow>(
  reader: Reader,
  rows: readonly T[],
): Promise<T[]> {
  if (!rows.length || !(await available(reader))) return [...rows];
  const records = (
    await reader.query<{ asset_id: string; inspection_json: unknown }>(
      "SELECT DISTINCT ON (asset_id) asset_id,inspection_json FROM image_asset_inspections WHERE asset_id=ANY($1::text[]) ORDER BY asset_id,revision DESC",
      [[...new Set(rows.map((row) => row.asset_id))]],
    )
  ).rows;
  const byAsset = new Map(records.map((record) => [record.asset_id, record.inspection_json]));
  return rows.map((row) => {
    const inspection = byAsset.get(row.asset_id);
    if (inspection === undefined || !isAdminImageAsset(row.asset_json)) return row;
    if (!isOutfitSchema("OutfitImageInspection", inspection))
      throw new Error("Stored image inspection violates its contract");
    return {
      ...row,
      asset_json: projectImageInspection(row.asset_json, inspection),
      ...(row.review_locked === undefined ? {} : { review_locked: true }),
    };
  });
}

export async function readImageInspectionRights(
  reader: Reader,
  assetIds: readonly string[],
  recordIds: readonly string[],
): Promise<components["schemas"]["RightsRecord"][]> {
  if (!recordIds.length || !(await available(reader))) return [];
  const rows = (
    await reader.query<{ record: unknown }>(
      `SELECT record FROM image_asset_inspections inspection
     CROSS JOIN LATERAL jsonb_array_elements(inspection.inspection_json->'rightsRecords') record
     WHERE inspection.asset_id=ANY($1::text[]) AND record->>'rightsRecordId'=ANY($2::text[])`,
      [[...assetIds], [...recordIds]],
    )
  ).rows;
  return rows.map(({ record }) => {
    if (!isOutfitSchema("RightsRecord", record))
      throw new Error("Inspection rights record violates its contract");
    return record;
  });
}

/** Freeze shares the same asset locks as inspection append, then rechecks current facts. */
export async function hasUnreadyInspectedOutfit(
  client: PoolClient,
  draftId: string,
): Promise<boolean> {
  if (!(await available(client))) return false;
  const selected = await client.query<{ asset_id: string }>(
    "SELECT asset_id FROM daily_outfit_uses WHERE draft_id=$1 AND plan_version IS NOT NULL AND status='reserved' AND asset_id IS NOT NULL",
    [draftId],
  );
  await lockImageFileAliases(
    client,
    selected.rows.map((row) => row.asset_id),
    "share",
  );
  const rows = (
    await client.query<AssetRow & { origin: string }>(
      `SELECT asset.asset_id,asset.asset_json,usage.origin FROM daily_outfit_uses usage
      JOIN daily_image_assets asset ON asset.asset_id=usage.asset_id
      WHERE usage.draft_id=$1 AND usage.plan_version IS NOT NULL AND usage.status='reserved'
      ORDER BY asset.asset_id FOR SHARE OF asset`,
      [draftId],
    )
  ).rows;
  const current = await withCurrentImageInspections(client, rows);
  // A check may have invalidated a reservation while this transaction waited
  // for the asset lock. Re-read after acquiring it rather than trusting the earlier summary.
  const invalidated = await client.query<{ unready: boolean }>(
    "SELECT EXISTS(SELECT 1 FROM daily_outfit_uses WHERE draft_id=$1 AND plan_version IS NOT NULL AND status='replacement_required') AS unready",
    [draftId],
  );
  if (invalidated.rows[0]?.unready) return true;
  return current.some((row) => !isFreshOutfitGenerationUsable(row.asset_json, false));
}
