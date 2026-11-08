import type { PoolClient } from "pg";

/** Resolve deny facts by immutable file identity. The returned asset_id belongs
 * to the caller's snapshot; event/audit IDs still identify the original fact. */
export const IMAGE_WITHDRAWAL_ALIASES_SQL = `SELECT DISTINCT ON (target.asset_id)
  withdrawal.withdrawal_event_id, withdrawal.content_version, target.asset_id,
  withdrawal.reason, withdrawal.withdrawn_at, withdrawal.audit_event_id
  FROM daily_image_assets target
  JOIN daily_image_assets source ON source.sha256=target.sha256
  JOIN image_asset_withdrawal_events withdrawal ON withdrawal.asset_id=source.asset_id
  WHERE target.asset_id=ANY($1::varchar[])
  ORDER BY target.asset_id, withdrawal.withdrawn_at, withdrawal.withdrawal_event_id`;

export async function lockImageFileAliases(
  client: Pick<PoolClient, "query">,
  assetIds: readonly string[],
  mode: "share" | "update",
): Promise<string[]> {
  if (assetIds.length === 0) return [];
  const result = await client.query<{ asset_id: string }>(
    `SELECT asset_id FROM daily_image_assets
     WHERE sha256 IN (SELECT sha256 FROM daily_image_assets WHERE asset_id=ANY($1::varchar[]))
     ORDER BY asset_id FOR ${mode === "share" ? "SHARE" : "UPDATE"}`,
    [assetIds],
  );
  return result.rows.map((row) => row.asset_id);
}

export async function withdrawnImageAssetIds(
  client: Pick<PoolClient, "query">,
  assetIds: readonly string[],
): Promise<string[]> {
  if (assetIds.length === 0) return [];
  // Re-read facts after locking, so a waiting writer cannot use a stale deny check.
  await lockImageFileAliases(client, assetIds, "share");
  const result = await client.query<{ asset_id: string }>(IMAGE_WITHDRAWAL_ALIASES_SQL, [assetIds]);
  return result.rows.map((row) => row.asset_id);
}
