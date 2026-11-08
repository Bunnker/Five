import { OUTFIT_USE_JSON } from "./postgres-outfit-use-json";
import { randomUUID } from "node:crypto";
import { inspectionNeedsReconfirmation, type ImageInspection } from "./image-inspection";
import type { PoolClient } from "pg";
import type { StoredContentReleaseEvent } from "../content-release/content-release.store";
import type { StoredDailyImageSet } from "../daily-images/daily-image-asset.store";
import type { DailyOutfitUse } from "./outfit-library.types";
import { isOutfitSchema } from "./outfit-library.validation";

type Actor = { actorId: string; requestId: string; reason: string; occurredAt: string };

function slotKey(slot: { imageSlot: string; audience?: { code: string } }): string {
  return `${slot.audience?.code ?? "legacy"}:${slot.imageSlot}`;
}

export async function outfitLibraryAvailable(client: PoolClient): Promise<boolean> {
  const row = (
    await client.query<{ table_name: string | null }>(
      "SELECT to_regclass('daily_outfit_uses') AS table_name",
    )
  ).rows[0];
  return row?.table_name != null;
}

async function uses(
  client: PoolClient,
  kind: "draft" | "version",
  id: string,
): Promise<DailyOutfitUse[]> {
  const rows = (
    await client.query<{ value: unknown }>(
      `SELECT ${OUTFIT_USE_JSON} AS value FROM daily_outfit_uses usage
      WHERE ${kind === "draft" ? "draft_id" : "content_version"}=$1 ORDER BY (status='released'),created_at DESC,use_id DESC FOR UPDATE`,
      [id],
    )
  ).rows;
  return rows.map(({ value }) => {
    if (!isOutfitSchema("DailyOutfitUse", value))
      throw new Error("Stored outfit lifecycle use is invalid");
    return {
      ...value,
      createdAt: new Date(value.createdAt).toISOString(),
      updatedAt: new Date(value.updatedAt).toISOString(),
      usedAt: value.usedAt === null ? null : new Date(value.usedAt).toISOString(),
    };
  });
}

async function event(
  client: PoolClient,
  use: DailyOutfitUse,
  action: string,
  actor: Actor,
  extra: Record<string, unknown> = {},
) {
  await client.query(
    `INSERT INTO outfit_library_events(event_id,resource_kind,resource_id,resource_revision,action,snapshot,
    actor_id,reason,request_id,occurred_at) VALUES($1,'use',$2,$3,$4,$5::jsonb,$6,$7,$8,$9)`,
    [
      `outfit-event-${randomUUID()}`,
      use.useId,
      use.revision,
      action,
      JSON.stringify({ ...use, ...extra }),
      actor.actorId,
      actor.reason,
      actor.requestId,
      actor.occurredAt,
    ],
  );
}

async function insert(
  client: PoolClient,
  use: DailyOutfitUse,
  actor: Actor,
  action: string,
  extra: Record<string, unknown> = {},
) {
  await client.query(
    `INSERT INTO daily_outfit_uses(use_id,revision,fortune_date,draft_id,image_slot,plan_version,asset_id,
    profile_revision,content_version,origin,status,reason,created_at,updated_at,used_at,audience_code)
    VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16)`,
    [
      use.useId,
      use.revision,
      use.fortuneDate,
      use.draftId,
      use.imageSlot,
      use.planVersion,
      use.assetId,
      use.profileRevision,
      use.contentVersion,
      use.origin,
      use.status,
      use.reason,
      use.createdAt,
      use.updatedAt,
      use.usedAt,
      use.audience?.code ?? "legacy",
    ],
  );
  await event(client, use, action, actor, extra);
}

async function update(
  client: PoolClient,
  use: DailyOutfitUse,
  actor: Actor,
  action: string,
  extra: Record<string, unknown> = {},
) {
  await client.query(
    `UPDATE daily_outfit_uses SET revision=$2,content_version=$3,status=$4,reason=$5,updated_at=$6,used_at=$7 WHERE use_id=$1`,
    [
      use.useId,
      use.revision,
      use.contentVersion,
      use.status,
      use.reason,
      use.updatedAt,
      use.usedAt,
    ],
  );
  await event(client, use, action, actor, extra);
}

/** Called while the draft is locked, after its immutable version/image set has
 * been inserted, and in the same transaction as marking it submitted. */
export async function bindFrozenOutfitUses(
  client: PoolClient,
  draftId: string,
  contentVersion: string,
  occurredAt: string,
  operator?: { actorId: string; requestId: string },
) {
  if (!(await outfitLibraryAvailable(client))) return;
  const actor: Actor = {
    actorId: operator?.actorId ?? "system-content-freeze",
    requestId: operator?.requestId ?? `outfit-freeze-${contentVersion}`,
    reason: "关联冻结内容版本，保留待发布预留。",
    occurredAt,
  };
  const existing = await uses(client, "draft", draftId);
  const imageSet = (
    await client.query<{ fortune_date: string; slots: unknown }>(
      "SELECT fortune_date::text,slots_json AS slots FROM daily_image_sets WHERE content_version=$1",
      [contentVersion],
    )
  ).rows[0];
  const frozenSlots = new Map<
    string,
    {
      imageSlot: DailyOutfitUse["imageSlot"];
      coverAssetId: string;
      audience?: DailyOutfitUse["audience"];
    }
  >();
  if (imageSet !== undefined && Array.isArray(imageSet.slots)) {
    for (const raw of imageSet.slots) {
      if (raw === null || typeof raw !== "object") continue;
      const slot: Record<string, unknown> = raw;
      if (
        !isOutfitSchema("DailyImageSlot", slot.imageSlot) ||
        typeof slot.coverAssetId !== "string"
      )
        continue;
      if (slot.audience !== undefined && !isOutfitSchema("Audience", slot.audience))
        throw new Error("Frozen outfit slot audience is invalid");
      const audience = isOutfitSchema("Audience", slot.audience) ? slot.audience : undefined;
      const key = slotKey({ imageSlot: slot.imageSlot, audience });
      if (frozenSlots.has(key)) throw new Error("Frozen outfit slot identity is duplicated");
      frozenSlots.set(key, {
        imageSlot: slot.imageSlot,
        coverAssetId: slot.coverAssetId,
        audience,
      });
    }
  }
  // A legacy reservation is not evidence that it belongs to the women's
  // channel. Refuse stale or ambiguous reservations before writing any binding.
  for (const use of existing.filter((use) => use.status !== "released")) {
    const slot = frozenSlots.get(slotKey(use));
    if (slot === undefined || slot.coverAssetId !== use.assetId)
      throw new Error("Reserved outfit does not match its frozen channel slot");
  }
  for (const use of existing.filter(
    (use) => use.status !== "released" && use.contentVersion === null,
  )) {
    if (use.assetId === null || use.status === "replacement_required")
      throw new Error("Unready outfit cannot be frozen");
    await update(
      client,
      {
        ...use,
        revision: use.revision + 1,
        contentVersion,
        updatedAt: occurredAt,
        reason: actor.reason,
      },
      actor,
      "use_reserved",
    );
  }
  // Old producers have no selected plan. Record their actual frozen cover and
  // explicit unknown plan rather than guessing one from image classification.
  if (imageSet === undefined || !Array.isArray(imageSet.slots)) return;
  const recorded = new Set(existing.filter((use) => use.status !== "released").map(slotKey));
  for (const [key, slot] of frozenSlots) {
    if (recorded.has(key)) continue;
    const use: DailyOutfitUse = {
      useId: `outfit-use-${randomUUID()}`,
      revision: 1,
      fortuneDate: imageSet.fortune_date,
      draftId,
      imageSlot: slot.imageSlot,
      ...(slot.audience === undefined ? {} : { audience: slot.audience }),
      planVersion: null,
      assetId: slot.coverAssetId,
      profileRevision: null,
      contentVersion,
      origin: "legacy_content",
      status: "reserved",
      reason: "从无搭配计划的旧生产内容补记封面，方案来源保持未知。",
      createdAt: occurredAt,
      updatedAt: occurredAt,
      usedAt: null,
    };
    await insert(client, use, { ...actor, reason: use.reason }, "use_reserved");
    recorded.add(key);
  }
}

/** Copy only ready selections that were actually carried into the new draft.
 * Released history is never revived; a new reservation keeps its source ID in
 * the audit event. Pending generation belongs to its original draft/job. */
export async function cloneOutfitReservations(
  client: PoolClient,
  sourceDraftId: string,
  targetDraftId: string,
  actor: Actor,
) {
  if (!(await outfitLibraryAvailable(client))) return;
  const source = await uses(client, "draft", sourceDraftId);
  const target = (
    await client.query<{ fortune_date: string }>(
      "SELECT fortune_date::text FROM content_drafts WHERE draft_id=$1",
      [targetDraftId],
    )
  ).rows[0];
  if (target === undefined) return;
  const selections = (
    await client.query<{ image_slot: string; asset_id: string; audience_code: string }>(
      "SELECT image_slot,asset_id,audience_code FROM draft_image_slot_selections WHERE draft_id=$1",
      [targetDraftId],
    )
  ).rows;
  const taken = new Set<string>();
  for (const prior of source) {
    if (
      prior.fortuneDate !== target.fortune_date ||
      prior.planVersion === null ||
      prior.assetId === null ||
      taken.has(slotKey(prior))
    )
      continue;
    if (
      !selections.some(
        (selection) =>
          selection.image_slot === prior.imageSlot &&
          selection.asset_id === prior.assetId &&
          selection.audience_code === (prior.audience?.code ?? "legacy"),
      )
    )
      continue;
    const use: DailyOutfitUse = {
      ...prior,
      useId: `outfit-use-${randomUUID()}`,
      revision: 1,
      draftId: targetDraftId,
      contentVersion: null,
      status: "reserved",
      usedAt: null,
      createdAt: actor.occurredAt,
      updatedAt: actor.occurredAt,
      reason: actor.reason,
    };
    await insert(client, use, actor, "use_reserved", { sourceUseId: prior.useId });
    taken.add(slotKey(prior));
  }
}

export async function markImageInspectionReservations(
  client: PoolClient,
  inspection: ImageInspection,
  requestId: string,
): Promise<void> {
  if (!(await outfitLibraryAvailable(client))) return;
  const rows = (
    await client.query<{ draft_id: string }>(
      `SELECT DISTINCT usage.draft_id FROM daily_outfit_uses usage JOIN content_drafts draft ON draft.draft_id=usage.draft_id
    WHERE usage.asset_id=$1 AND usage.status='reserved' AND usage.plan_version IS NOT NULL AND draft.submitted_content_version IS NULL
    ORDER BY usage.draft_id`,
      [inspection.assetId],
    )
  ).rows;
  const actor: Actor = {
    actorId: inspection.actorId,
    requestId,
    occurredAt: inspection.recordedAt,
    reason: "素材检查结果已变化，请重新确认未提交的选用。",
  };
  for (const row of rows)
    for (const use of await uses(client, "draft", row.draft_id)) {
      if (
        use.assetId !== inspection.assetId ||
        use.status !== "reserved" ||
        !inspectionNeedsReconfirmation(inspection.reviewStatus)
      )
        continue;
      await update(
        client,
        {
          ...use,
          revision: use.revision + 1,
          status: "replacement_required",
          reason: actor.reason,
          updatedAt: inspection.recordedAt,
        },
        actor,
        "use_replacement_required",
        { inspectionId: inspection.inspectionId },
      );
    }
}

export async function markWithdrawnOutfitReservations(
  client: PoolClient,
  assetId: string,
  auditEventId: string,
  occurredAt: string,
) {
  if (!(await outfitLibraryAvailable(client))) return;
  const audit = (
    await client.query<{ actor_id: string; request_id: string; reason: string }>(
      "SELECT actor_id,request_id,reason FROM content_lifecycle_audit_events WHERE audit_event_id=$1",
      [auditEventId],
    )
  ).rows[0];
  if (audit === undefined) throw new Error("Withdrawal audit is missing");
  const actor: Actor = {
    actorId: audit.actor_id,
    requestId: audit.request_id,
    reason: audit.reason,
    occurredAt,
  };
  const rows = (
    await client.query<{ draft_id: string }>(
      `SELECT DISTINCT usage.draft_id FROM daily_outfit_uses usage
    JOIN daily_image_assets asset ON asset.asset_id=usage.asset_id WHERE usage.status='reserved'
      AND asset.sha256=(SELECT sha256 FROM daily_image_assets WHERE asset_id=$1)`,
      [assetId],
    )
  ).rows;
  const hashes = (
    await client.query<{ asset_id: string }>(
      "SELECT asset_id FROM daily_image_assets WHERE sha256=(SELECT sha256 FROM daily_image_assets WHERE asset_id=$1)",
      [assetId],
    )
  ).rows;
  const aliases = new Set(hashes.map((row) => row.asset_id));
  for (const row of rows)
    for (const use of await uses(client, "draft", row.draft_id)) {
      if (use.status !== "reserved" || use.assetId === null || !aliases.has(use.assetId)) continue;
      await update(
        client,
        {
          ...use,
          revision: use.revision + 1,
          status: "replacement_required",
          reason: actor.reason,
          updatedAt: occurredAt,
        },
        actor,
        "use_replacement_required",
        { withdrawalAuditEventId: auditEventId },
      );
    }
}

export async function syncOutfitDeliveryAfterWithdrawal(
  client: PoolClient,
  assetId: string,
  auditEventId: string,
  occurredAt: string,
  imageSetFor: (version: string) => Promise<StoredDailyImageSet | null>,
) {
  if (!(await outfitLibraryAvailable(client))) return;
  const audit = (
    await client.query<{ actor_id: string; request_id: string; reason: string }>(
      "SELECT actor_id,request_id,reason FROM content_lifecycle_audit_events WHERE audit_event_id=$1",
      [auditEventId],
    )
  ).rows[0];
  if (audit === undefined) throw new Error("Withdrawal audit is missing");
  const actor: Actor = {
    actorId: audit.actor_id,
    requestId: audit.request_id,
    reason: "图片停用后更新实际公开交付记录。",
    occurredAt,
  };
  const versions = (
    await client.query<{ content_version: string }>(
      `SELECT DISTINCT version.content_version,version.fortune_date FROM content_versions version
    JOIN content_lifecycle_days day ON day.active_content_version=version.content_version
    JOIN daily_image_sets image_set ON image_set.content_version=version.content_version
    WHERE version.state='published' AND EXISTS(SELECT 1 FROM jsonb_array_elements(image_set.assets_json) asset
      WHERE asset->>'sha256'=(SELECT sha256 FROM daily_image_assets WHERE asset_id=$1)) ORDER BY version.fortune_date,version.content_version`,
      [assetId],
    )
  ).rows;
  for (const version of versions) {
    const imageSet = await imageSetFor(version.content_version);
    if (imageSet === null) continue;
    for (const current of await uses(client, "version", version.content_version)) {
      if (current.status !== "published") continue;
      const slot = imageSet.slots.find((slot) => slotKey(slot) === slotKey(current));
      const servedIds =
        slot?.servedCoverAssetId == null
          ? []
          : [...new Set([slot.servedCoverAssetId, ...slot.servedDetailAssetIds])];
      const previous = (
        await client.query<{ ids: unknown }>(
          `SELECT snapshot->'servedAssetIds' AS ids FROM outfit_library_events
        WHERE resource_id=$1 AND snapshot ? 'servedAssetIds' ORDER BY resource_revision DESC LIMIT 1`,
          [current.useId],
        )
      ).rows[0];
      if (previous !== undefined && JSON.stringify(previous.ids) === JSON.stringify(servedIds))
        continue;
      const groups = (
        await client.query<{ asset_id: string; image_group_id: string | null }>(
          `SELECT current.asset_id,
        CASE WHEN profile.confirmed THEN profile.definition->>'imageGroupId' ELSE NULL END AS image_group_id
        FROM outfit_image_profile_currents current LEFT JOIN outfit_image_profile_versions profile
          ON profile.asset_id=current.asset_id AND profile.revision=current.current_revision WHERE current.asset_id=ANY($1::text[])`,
          [servedIds],
        )
      ).rows;
      await update(
        client,
        { ...current, revision: current.revision + 1, updatedAt: occurredAt, reason: actor.reason },
        actor,
        "use_published",
        {
          withdrawalAuditEventId: auditEventId,
          servedAssetId: slot?.servedCoverAssetId ?? null,
          servedAssetIds: servedIds,
          servedImages: servedIds.map((id) => ({
            assetId: id,
            sha256: imageSet.assets.find((asset) => asset.assetId === id)?.sha256 ?? null,
            imageGroupId: groups.find((group) => group.asset_id === id)?.image_group_id ?? null,
          })),
        },
      );
    }
  }
}

/** Release transitions and their outfit facts commit atomically. Actual image
 * delivery is recorded separately from the selected cover, including fallback
 * cards; neither a schedule nor an omitted optional image is a publication. */
export async function syncReleasedOutfitUses(
  client: PoolClient,
  release: StoredContentReleaseEvent,
  imageSetFor: (contentVersion: string) => Promise<StoredDailyImageSet | null>,
) {
  if (!(await outfitLibraryAvailable(client))) return;
  const actor: Actor = {
    actorId: release.actorId,
    requestId: release.requestId,
    reason: release.reason,
    occurredAt: release.occurredAt,
  };
  for (const transition of release.transitions) {
    const version = transition.contentVersion;
    const imageSet =
      transition.toState === "scheduled" || transition.toState === "published"
        ? await imageSetFor(version)
        : null;
    const all = await uses(client, "version", version);
    if (all.length === 0) continue;
    if (transition.toState !== "scheduled" && transition.toState !== "published") {
      for (const use of all.filter((use) => use.status !== "released"))
        await update(
          client,
          {
            ...use,
            revision: use.revision + 1,
            status: "released",
            reason: actor.reason,
            updatedAt: actor.occurredAt,
          },
          actor,
          "use_released",
          { releaseEventId: release.releaseEventId },
        );
      continue;
    }
    const handled = new Set<string>();
    for (const previous of all) {
      if (handled.has(slotKey(previous))) continue;
      handled.add(slotKey(previous));
      const slot = imageSet?.slots.find((slot) => slotKey(slot) === slotKey(previous));
      const servedAssetId = slot?.servedCoverAssetId ?? null;
      const published = transition.toState === "published" && servedAssetId !== null;
      const servedIds =
        servedAssetId === null
          ? []
          : [...new Set([servedAssetId, ...(slot?.servedDetailAssetIds ?? [])])];
      const groups = published
        ? (
            await client.query<{ asset_id: string; image_group_id: string | null }>(
              `SELECT current.asset_id,
        CASE WHEN profile.confirmed THEN profile.definition->>'imageGroupId' ELSE NULL END AS image_group_id
        FROM outfit_image_profile_currents current LEFT JOIN outfit_image_profile_versions profile
          ON profile.asset_id=current.asset_id AND profile.revision=current.current_revision WHERE current.asset_id=ANY($1::text[])`,
              [servedIds],
            )
          ).rows
        : [];
      const status =
        transition.toState === "scheduled"
          ? servedAssetId === previous.assetId
            ? "reserved"
            : "replacement_required"
          : published
            ? "published"
            : "released";
      const extra = {
        releaseEventId: release.releaseEventId,
        servedAssetId: published ? servedAssetId : null,
        ...(transition.toState === "published"
          ? {
              servedAssetIds: servedIds,
              servedImages: servedIds.map((assetId) => ({
                assetId,
                sha256: imageSet?.assets.find((asset) => asset.assetId === assetId)?.sha256 ?? null,
                imageGroupId:
                  groups.find((group) => group.asset_id === assetId)?.image_group_id ?? null,
              })),
            }
          : {}),
      };
      if (previous.status === "released") {
        if (status === "released") continue;
        const use: DailyOutfitUse = {
          ...previous,
          origin: previous.origin === "legacy_import" ? "legacy_content" : previous.origin,
          useId: `outfit-use-${randomUUID()}`,
          revision: 1,
          status,
          reason: actor.reason,
          createdAt: actor.occurredAt,
          updatedAt: actor.occurredAt,
          usedAt: published ? actor.occurredAt : null,
        };
        await insert(client, use, actor, published ? "use_published" : "use_reserved", {
          ...extra,
          sourceUseId: previous.useId,
        });
      } else {
        const use: DailyOutfitUse = {
          ...previous,
          revision: previous.revision + 1,
          status,
          reason: actor.reason,
          updatedAt: actor.occurredAt,
          usedAt: previous.usedAt ?? (published ? actor.occurredAt : null),
        };
        await update(
          client,
          use,
          actor,
          published ? "use_published" : status === "released" ? "use_released" : "use_reserved",
          extra,
        );
      }
    }
  }
}
