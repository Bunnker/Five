import type { Pool, PoolClient } from "pg";
import type { DailyOutfitUse, PublishedOutfitImage } from "./outfit-library.types";

export type OutfitPublicationReceipt = { assetIds: string[]; images: PublishedOutfitImage[] };

export async function readOutfitPublicationReceipts(
  reader: Pool | PoolClient,
  useIds: readonly string[],
): Promise<Map<string, OutfitPublicationReceipt>> {
  const result = new Map<string, OutfitPublicationReceipt>();
  if (useIds.length === 0) return result;
  const rows = (
    await reader.query<{ resource_id: string; snapshot: unknown }>(
      `SELECT resource_id,snapshot FROM outfit_library_events
    WHERE resource_kind='use' AND resource_id=ANY($1::text[]) AND snapshot ? 'servedAssetIds' ORDER BY occurred_at,event_id`,
      [useIds],
    )
  ).rows;
  for (const row of rows) {
    if (row.snapshot === null || typeof row.snapshot !== "object" || Array.isArray(row.snapshot))
      continue;
    const snapshot = row.snapshot as Record<string, unknown>;
    if (
      !Array.isArray(snapshot.servedAssetIds) ||
      !snapshot.servedAssetIds.every((id) => typeof id === "string")
    )
      continue;
    const receipt = result.get(row.resource_id) ?? { assetIds: [], images: [] };
    receipt.assetIds = [...new Set([...receipt.assetIds, ...snapshot.servedAssetIds])];
    if (Array.isArray(snapshot.servedImages))
      for (const raw of snapshot.servedImages) {
        if (raw === null || typeof raw !== "object" || typeof raw.assetId !== "string") continue;
        const value: PublishedOutfitImage = {
          assetId: raw.assetId,
          sha256: typeof raw.sha256 === "string" ? raw.sha256 : null,
          imageGroupId: typeof raw.imageGroupId === "string" ? raw.imageGroupId : null,
        };
        if (
          !receipt.images.some(
            (image) => image.assetId === value.assetId && image.imageGroupId === value.imageGroupId,
          )
        )
          receipt.images.push(value);
      }
    result.set(row.resource_id, receipt);
  }
  return result;
}

export async function withPublishedAssets(
  reader: Pool | PoolClient,
  uses: DailyOutfitUse[],
): Promise<DailyOutfitUse[]> {
  const receipts = await readOutfitPublicationReceipts(
    reader,
    uses.map((use) => use.useId),
  );
  return uses.map((use) => {
    const receipt = receipts.get(use.useId);
    return receipt === undefined ? use : { ...use, publishedAssetIds: receipt.assetIds };
  });
}
