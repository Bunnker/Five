import { OUTFIT_USE_JSON } from "./postgres-outfit-use-json";
import {
  withCurrentImageInspections,
  readImageInspectionRights,
} from "./postgres-image-inspection-projection";
import { randomUUID } from "node:crypto";
import type { components } from "@five/api-contract";
import { isAdminImageAsset } from "@five/api-contract/runtime";
import type { PoolClient } from "pg";
import { prepareImmediatePublicationModules } from "../content-lifecycle/immediate-publication-modules";
import type { StoredDraftImageAsset } from "../daily-images/daily-image-asset.store";
import { outfitHash, isFreshOutfitGenerationUsable } from "./outfit-library.rules";
import { projectSelectedOutfit } from "./outfit-plan-projection";
import { outfitSlotSnapshot } from "./outfit-slot-snapshot";
import { isOutfitSchema } from "./outfit-library.validation";
import type { DailyOutfitUse } from "./outfit-library.types";

export async function readSlotSelection(
  client: PoolClient,
  draftId: string,
  imageSlot: string,
  audience?: components["schemas"]["Audience"],
) {
  const row = (
    await client.query<{ asset_id: string; selection_revision: string }>(
      "SELECT asset_id,selection_revision FROM draft_image_slot_selections WHERE draft_id=$1 AND image_slot=$2 AND audience_code=$3",
      [draftId, imageSlot, audience?.code ?? "legacy"],
    )
  ).rows[0];
  return row === undefined
    ? null
    : { assetId: row.asset_id, revision: Number(row.selection_revision) };
}

export async function recordOutfitUseEvent(
  client: PoolClient,
  use: DailyOutfitUse,
  action: string,
  actorId: string,
  requestId: string,
  reason: string,
  occurredAt: string,
) {
  await client.query(
    `INSERT INTO outfit_library_events(event_id,resource_kind,resource_id,resource_revision,
    action,snapshot,actor_id,reason,request_id,occurred_at) VALUES($1,'use',$2,$3,$4,$5::jsonb,$6,$7,$8,$9)`,
    [
      `outfit-event-${randomUUID()}`,
      use.useId,
      use.revision,
      action,
      JSON.stringify(use),
      actorId,
      reason,
      requestId,
      occurredAt,
    ],
  );
}

export async function selectOutfitAsset(
  client: PoolClient,
  input: {
    audience?: components["schemas"]["Audience"];
    draftId: string;
    imageSlot: string;
    assetId: string;
    generated: boolean;
    actorId: string;
    reason: string;
    requestId: string;
    occurredAt: string;
  },
) {
  await client.query(
    `INSERT INTO draft_image_slot_selections(draft_id,image_slot,asset_id,selection_revision,
    selection_source,source_job_id,actor_id,reason,request_id,selected_at,audience_code) VALUES($1,$2,$3,1,$4,NULL,$5,$6,$7,$8,$9)
    ON CONFLICT(draft_id,image_slot,audience_code) DO UPDATE SET asset_id=EXCLUDED.asset_id,
      selection_revision=draft_image_slot_selections.selection_revision+1,selection_source=EXCLUDED.selection_source,
      source_job_id=NULL,actor_id=EXCLUDED.actor_id,reason=EXCLUDED.reason,request_id=EXCLUDED.request_id,selected_at=EXCLUDED.selected_at`,
    [
      input.draftId,
      input.imageSlot,
      input.assetId,
      input.generated ? "outfit_generation" : "correction_library",
      input.actorId,
      input.reason,
      input.requestId,
      input.occurredAt,
      input.audience?.code ?? "legacy",
    ],
  );
}

/** Rebuild when a primary and another real cover exist. On the first generated cover
 * an initial draft remains incomplete; the second completion projects every
 * ready plan, so completion order cannot lose the first outfit's instructions. */
export async function projectReadyOutfits(
  client: PoolClient,
  draftId: string,
  fortuneDate: string,
  modules: components["schemas"]["DraftModules"],
  options: { includePendingSelections: boolean } = { includePendingSelections: false },
): Promise<components["schemas"]["DraftModules"]> {
  if (modules.audience_channels === undefined)
    return projectReadyAudienceOutfits(client, draftId, fortuneDate, modules, options);
  const result = structuredClone(modules);
  const channels = result.audience_channels!;
  for (const channel of channels) {
    const scoped = {
      ...result,
      copy_and_formula: channel.copy_and_formula,
      visual_and_rights: channel.visual_and_rights,
    };
    delete scoped.audience_channels;
    const projected = await projectReadyAudienceOutfits(
      client,
      draftId,
      fortuneDate,
      scoped,
      options,
      channel.audience,
    );
    if (projected.copy_and_formula === null)
      throw new Error("Selected outfit channel copy is missing");
    channel.copy_and_formula = projected.copy_and_formula;
    if (projected.visual_and_rights !== null)
      channel.visual_and_rights = projected.visual_and_rights;
    if (
      channel.audience.code === "adult_women" ||
      (!channels.some((item) => item.audience.code === "adult_women") && channel === channels[0])
    )
      result.poster_consistency = projected.poster_consistency;
  }
  const compatibility =
    channels.find((channel) => channel.audience.code === "adult_women") ?? channels[0];
  if (compatibility !== undefined) {
    result.copy_and_formula = structuredClone(compatibility.copy_and_formula);
    result.visual_and_rights = isOutfitSchema(
      "VisualAndRightsModule",
      compatibility.visual_and_rights,
    )
      ? structuredClone(compatibility.visual_and_rights)
      : null;
  }
  if (!isOutfitSchema("DraftModules", result))
    throw new Error("Projected outfit channels are invalid");
  return result;
}

async function projectReadyAudienceOutfits(
  client: PoolClient,
  draftId: string,
  fortuneDate: string,
  modules: components["schemas"]["DraftModules"],
  options: { includePendingSelections: boolean },
  audience?: components["schemas"]["Audience"],
): Promise<components["schemas"]["DraftModules"]> {
  let result = structuredClone(modules);
  const rows = (
    await client.query<{
      asset_json: unknown;
      asset_id: string;
      image_slot: components["schemas"]["DailyImageSlot"];
      review_locked: boolean;
      storage_key: string;
      uploaded_at: Date | string;
    }>(
      `SELECT asset.asset_id,asset.asset_json,
    selection.image_slot,candidate.review_locked,asset.storage_key,candidate.uploaded_at FROM draft_image_slot_selections selection
    JOIN draft_image_candidates candidate ON candidate.draft_id=selection.draft_id AND candidate.asset_id=selection.asset_id
      AND candidate.image_slot=selection.image_slot AND candidate.audience_code=selection.audience_code
    JOIN daily_image_assets asset ON asset.asset_id=selection.asset_id WHERE selection.draft_id=$1 AND selection.audience_code=$2`,
      [draftId, audience?.code ?? "legacy"],
    )
  ).rows;
  const candidates: StoredDraftImageAsset[] = (
    await withCurrentImageInspections(client, rows)
  ).flatMap((row) =>
    isAdminImageAsset(row.asset_json)
      ? [
          {
            ...(audience === undefined ? {} : { audience }),
            asset: row.asset_json,
            draftId,
            fortuneDate,
            imageSlot: row.image_slot,
            reviewLocked: row.review_locked,
            selectedForSlot: true,
            selectionSource: "outfit_generation",
            storageKey: row.storage_key,
            uploadedAt: new Date(row.uploaded_at).toISOString(),
          },
        ]
      : [],
  );
  if (result.visual_and_rights === null || result.visual_and_rights.looks.length === 0) {
    const prepared = prepareImmediatePublicationModules(result, candidates);
    if (prepared === null) return result;
    result = prepared;
  }
  const plans = (
    await client.query<{
      definition: unknown;
      image_slot: components["schemas"]["DailyImageSlot"];
      asset_id: string;
      origin: string;
      status: string;
    }>(
      `SELECT plan.definition,usage.image_slot,usage.asset_id,usage.origin,usage.status FROM daily_outfit_uses usage
      JOIN outfit_plans plan ON plan.plan_version=usage.plan_version
      JOIN draft_image_slot_selections selection ON selection.draft_id=usage.draft_id
        AND selection.image_slot=usage.image_slot AND selection.asset_id=usage.asset_id
        AND selection.audience_code=usage.audience_code
      WHERE usage.draft_id=$1 AND usage.audience_code=$3 AND (usage.status='reserved'
        OR ($2 AND usage.status='replacement_required' AND usage.origin='library'))
      ORDER BY usage.image_slot`,
      [draftId, options.includePendingSelections, audience?.code ?? "legacy"],
    )
  ).rows;
  for (const row of plans) {
    if (!isOutfitSchema("OutfitPlanDefinition", row.definition))
      throw new Error("Stored selected plan is invalid");
    if (audience !== undefined && row.definition.audience.code !== audience.code)
      throw new Error("Selected outfit plan belongs to another audience");
    const asset = candidates.find((candidate) => candidate.asset.assetId === row.asset_id)?.asset;
    if (asset === undefined) throw new Error("Selected outfit candidate is missing");
    const old = result.visual_and_rights?.looks.find((look) => look.imageSlot === row.image_slot);
    let fallback = old?.fallbackAssetId ?? null;
    if (row.image_slot !== "optional" && (fallback === null || fallback === asset.assetId))
      fallback =
        result.visual_and_rights?.looks.find((look) => look.imageSlot !== row.image_slot)
          ?.coverAssetId ?? null;
    const projected = projectSelectedOutfit({
      ...(audience === undefined ? {} : { identityScope: audience.code }),
      modules: result,
      plan: row.definition,
      fortuneDate,
      imageSlot: row.image_slot,
      asset,
      fallbackAssetId: fallback,
    });
    if (projected.kind !== "ready") throw new Error(projected.message);
    result = projected.modules;
  }
  const visual = result.visual_and_rights;
  if (visual !== null) {
    const known = new Set(visual.rightsRecords.map((record) => record.rightsRecordId));
    for (const asset of visual.assets) {
      const missing = asset.rightsRecordIds.filter((id) => !known.has(id));
      if (missing.length === 0) continue;
      const records = (
        await client.query<{ record: unknown }>(
          `SELECT record FROM (
        SELECT snapshot AS modules,created_at,0 AS priority FROM content_versions
        UNION ALL SELECT modules,updated_at AS created_at,1 AS priority FROM content_drafts
      ) source CROSS JOIN LATERAL (
        SELECT source.modules->'visual_and_rights' AS visual
        UNION ALL SELECT channel->'visual_and_rights' FROM jsonb_array_elements(COALESCE(source.modules->'audience_channels','[]'::jsonb)) channel
      ) scope CROSS JOIN LATERAL jsonb_array_elements(COALESCE(scope.visual->'rightsRecords','[]'::jsonb)) record
      WHERE scope.visual->'assets' @> $1::jsonb
        AND record->>'rightsRecordId'=ANY($2::text[]) ORDER BY priority,created_at DESC`,
          [JSON.stringify([{ assetId: asset.assetId }]), missing],
        )
      ).rows;
      for (const row of records)
        if (isOutfitSchema("RightsRecord", row.record) && !known.has(row.record.rightsRecordId)) {
          visual.rightsRecords.push(row.record);
          known.add(row.record.rightsRecordId);
        }
      for (const record of await readImageInspectionRights(
        client,
        [asset.assetId],
        missing.filter((id) => !known.has(id)),
      )) {
        if (!known.has(record.rightsRecordId)) {
          visual.rightsRecords.push(record);
          known.add(record.rightsRecordId);
        }
      }
      for (const id of missing.filter((id) => !known.has(id))) {
        // An unfinished material record is retained as unfinished, including
        // catalogue reuse under Issue #59. Never invent cleared evidence.
        if (asset.rightsStatus !== "pending")
          throw new Error("选用素材的权利记录缺失，请补齐来源记录。");
        const source = candidates.find((candidate) => candidate.asset.assetId === asset.assetId)!;
        // This is the same explicit pending record used for first publication,
        // never a fabricated clearance or a change to the original asset.
        visual.rightsRecords.push({
          rightsRecordId: id,
          kind: "internal_record",
          recordedAt: source.uploadedAt,
          reference: `待补权利材料，不代表审核通过：${asset.assetId}`,
        });
        known.add(id);
      }
    }
  }
  return result;
}

/** The caller holds the global selection lock, correction/draft and job locks,
 * in that order. This function and job completion commit in the same transaction. */
export async function completeGeneratedOutfit(
  client: PoolClient,
  input: {
    useId: string;
    audience?: components["schemas"]["Audience"];
    jobId: string;
    assetId: string;
    draftId: string;
    imageSlot: components["schemas"]["DailyImageSlot"];
    correctionId: string;
    snapshot: unknown;
    actorId: string;
    requestId: string;
    completedAt: string;
  },
): Promise<boolean> {
  const found = (
    await client.query<{
      value: unknown;
      modules: unknown;
      asset_json: unknown;
      sha256: string;
      withdrawn: boolean;
      ready: boolean;
    }>(
      `SELECT ${OUTFIT_USE_JSON} AS value,
      draft.modules,asset.asset_json,asset.sha256,
      EXISTS(SELECT 1 FROM image_asset_withdrawal_events event JOIN daily_image_assets blocked ON blocked.asset_id=event.asset_id
        WHERE blocked.sha256=asset.sha256) AS withdrawn,
      EXISTS(SELECT 1 FROM outfit_generation_checkpoints checkpoint WHERE checkpoint.use_id=usage.use_id
        AND checkpoint.job_id=$2 AND checkpoint.state='stored' AND checkpoint.asset_id=$3) AS ready
    FROM daily_outfit_uses usage JOIN content_drafts draft ON draft.draft_id=usage.draft_id
    JOIN day_correction_image_jobs job ON job.job_id=$2 AND job.outfit_use_id=usage.use_id
      AND job.audience_code=usage.audience_code AND job.draft_id=usage.draft_id AND job.image_slot=usage.image_slot
    JOIN draft_image_candidates candidate ON candidate.draft_id=usage.draft_id AND candidate.asset_id=$3
      AND candidate.image_slot=usage.image_slot AND candidate.audience_code=usage.audience_code
    JOIN daily_image_assets asset ON asset.asset_id=candidate.asset_id WHERE usage.use_id=$1 AND usage.draft_id=$4
      AND usage.image_slot=$5 AND usage.status='reserved' AND usage.origin='generated'
      AND usage.audience_code=$6
      AND draft.submitted_content_version IS NULL FOR UPDATE OF usage,asset`,
      [
        input.useId,
        input.jobId,
        input.assetId,
        input.draftId,
        input.imageSlot,
        input.audience?.code ?? "legacy",
      ],
    )
  ).rows[0];
  if (found === undefined || !found.ready) return false;
  const row = (
    await withCurrentImageInspections(client, [{ ...found, asset_id: input.assetId }])
  )[0]!;
  if (
    !isOutfitSchema("DailyOutfitUse", row.value) ||
    !isOutfitSchema("DraftModules", row.modules) ||
    !isAdminImageAsset(row.asset_json)
  )
    throw new Error("Generated outfit completion data is invalid");
  const selection = await readSlotSelection(client, input.draftId, input.imageSlot, input.audience);
  const snapshot = outfitSlotSnapshot(row.modules, input.imageSlot, selection, input.audience);
  const duplicate =
    (
      await client.query(
        `SELECT 1 FROM draft_image_slot_selections selection
    JOIN daily_image_assets asset ON asset.asset_id=selection.asset_id WHERE selection.draft_id=$1
      AND (selection.image_slot<>$2 OR selection.audience_code<>$4) AND asset.sha256=$3`,
        [input.draftId, input.imageSlot, row.sha256, input.audience?.code ?? "legacy"],
      )
    ).rowCount !== 0;
  const unchanged = input.snapshot !== null && outfitHash(snapshot) === outfitHash(input.snapshot);
  const usable =
    unchanged && !duplicate && isFreshOutfitGenerationUsable(row.asset_json, row.withdrawn);
  const use: DailyOutfitUse = {
    ...row.value,
    revision: row.value.revision + 1,
    assetId: input.assetId,
    status: usable ? "reserved" : "replacement_required",
    updatedAt: input.completedAt,
  };
  await client.query(
    "UPDATE daily_outfit_uses SET revision=$2,asset_id=$3,status=$4,updated_at=$5 WHERE use_id=$1",
    [use.useId, use.revision, use.assetId, use.status, input.completedAt],
  );
  if (usable) {
    await selectOutfitAsset(client, {
      ...(input.audience === undefined ? {} : { audience: input.audience }),
      draftId: input.draftId,
      imageSlot: input.imageSlot,
      assetId: input.assetId,
      generated: true,
      actorId: input.actorId,
      reason: use.reason,
      requestId: input.requestId,
      occurredAt: input.completedAt,
    });
    const modules = await projectReadyOutfits(client, input.draftId, use.fortuneDate, row.modules);
    await client.query(
      "UPDATE content_drafts SET modules=$2::jsonb,draft_revision=draft_revision+1,updated_at=$3 WHERE draft_id=$1",
      [input.draftId, JSON.stringify(modules), input.completedAt],
    );
  }
  await client.query(
    "UPDATE day_corrections SET correction_revision=correction_revision+1,updated_at=$2 WHERE correction_id=$1",
    [input.correctionId, input.completedAt],
  );
  await recordOutfitUseEvent(
    client,
    use,
    usable ? "use_image_attached" : "use_replacement_required",
    input.actorId,
    input.requestId,
    usable ? "固定方案图片已准备并选入。" : "生成结果已保留；槽位有后续修改或图片不可直接选用。",
    input.completedAt,
  );
  return usable;
}
