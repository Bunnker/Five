import {
  IMAGE_WITHDRAWAL_ALIASES_SQL,
  lockImageFileAliases,
  withdrawnImageAssetIds,
} from "../daily-images/postgres-image-withdrawals";
import {
  withCurrentImageInspections,
  hasUnreadyInspectedOutfit,
} from "../outfit-library/postgres-image-inspection-projection";
import { isAdminImageAsset } from "@five/api-contract/runtime";
import type { Pool, PoolClient } from "pg";
import {
  bindFrozenOutfitUses,
  cloneOutfitReservations,
  markWithdrawnOutfitReservations,
  syncOutfitDeliveryAfterWithdrawal,
} from "../outfit-library/postgres-outfit-lifecycle";

import type {
  AuditCursor,
  ContentDraft,
  ContentDraftSummary,
  ContentLifecycleStore,
  ContentLifecycleTransaction,
  ContentState,
  ContentVersionListReadView,
  ContentVersionReadView,
  DailyImageSetReadView,
  DraftImageAssetReadView,
  DraftModules,
  IdempotencyOperation,
  LifecycleProjection,
  PreflightCheck,
  StoredAuditEvent,
  StoredContentVersion,
  StoredDraft,
  StoredLifecycleIdempotency,
  StoredMasterReviewEvidence,
} from "./content-lifecycle.store";
import type {
  StoredCachePurgeIntent,
  StoredDailyImageSet,
  StoredDraftImageAsset,
  StoredImageAsset,
  StoredDraftImageSlotSelection,
  StoredImageCachePurgeIntent,
  StoredImageAssetWithdrawalEvent,
} from "../daily-images/daily-image-asset.store";
import type { ImageCachePurgeStore } from "../daily-images/image-cache-purge.store";
import {
  isDeliveredImageAsset,
  projectDailyImageSet,
} from "../daily-images/image-delivery-projection";

interface DraftRow {
  created_at: Date | string;
  draft_id: string;
  draft_revision: number | string;
  fortune_date: string;
  modules: unknown;
  submitted_content_version: string | null;
  updated_at: Date | string;
}

interface ProjectionRow {
  active_content_version: string | null;
  fortune_date: string;
  lifecycle_revision: number | string;
}

interface VersionRow {
  content_version: string;
  created_at: Date | string;
  draft_id: string;
  effective_from: Date | string | null;
  effective_to: Date | string | null;
  fortune_date: string;
  preflight_checks: unknown;
  snapshot: unknown;
  state: Exclude<ContentState, "draft">;
}

interface EvidenceRow {
  conclusion: StoredMasterReviewEvidence["conclusion"];
  content_version: string;
  evidence_id: string;
  notes: string;
  recorded_at: Date | string;
  recorded_revision: number | string;
  references_json: unknown;
  reviewed_at: Date | string;
  reviewer_display_name: string;
}

interface IdempotencyRow {
  idempotency_key: string;
  operation: IdempotencyOperation;
  request_hash: string;
  resource_id: string;
  response_json: unknown;
}

interface AuditRow {
  action: string;
  actor_id: string;
  audit_event_id: string;
  content_version: string;
  fortune_date: string;
  from_state: ContentState | null;
  idempotency_key: string;
  occurred_at: Date | string;
  reason: string;
  request_id: string;
  to_state: ContentState;
}

interface DraftImageAssetRow {
  audience_code: string;
  asset_id: string;
  asset_json: unknown;
  draft_id: string;
  fortune_date: string;
  image_slot: StoredDraftImageAsset["imageSlot"];
  review_locked: boolean;
  selection_source: StoredDraftImageAsset["selectionSource"];
  selected_for_slot: boolean;
  storage_key: string;
  uploaded_at: Date | string;
}

interface DailyImageSetRow {
  assets_json: unknown;
  content_version: string;
  fortune_date: string;
  lifecycle_revision: number | string;
  slots_json: unknown;
}

interface ImageAssetWithdrawalRow {
  asset_id: string;
  audit_event_id: string;
  content_version: string;
  reason: string;
  withdrawal_event_id: string;
  withdrawn_at: Date | string;
}

interface ImageCachePurgeIntentRow {
  asset_id: string;
  attempt_token: string | null;
  attempts: number | string;
  available_at: Date | string;
  claimed_at: Date | string | null;
  content_version: string;
  created_at: Date | string;
  fortune_date: string;
  last_error: string | null;
  lease_expires_at: Date | string | null;
  processed_at: Date | string | null;
  purge_intent_id: string;
  request_id: string;
  status: StoredImageCachePurgeIntent["status"];
  worker_id: string | null;
}

const DRAFT_COLUMNS = `
  draft_id,
  fortune_date::text,
  draft_revision,
  modules,
  submitted_content_version,
  created_at,
  updated_at
`;

const VERSION_COLUMNS = `
  content_version,
  draft_id,
  fortune_date::text,
  state,
  snapshot,
  preflight_checks,
  created_at,
  effective_from,
  effective_to
`;

const EVIDENCE_COLUMNS = `
  evidence_id,
  content_version,
  reviewer_display_name,
  reviewed_at,
  conclusion,
  notes,
  references_json,
  recorded_at,
  recorded_revision
`;

const DRAFT_IMAGE_ASSET_COLUMNS = `
  candidate.asset_id,
  candidate.draft_id,
  candidate.fortune_date::text,
  candidate.audience_code,
  candidate.image_slot,
  candidate.review_locked,
  EXISTS (
    SELECT 1
      FROM draft_image_slot_selections AS selection
     WHERE selection.draft_id = candidate.draft_id
       AND selection.image_slot = candidate.image_slot
       AND selection.audience_code = candidate.audience_code
       AND selection.asset_id = candidate.asset_id
  ) AS selected_for_slot,
  (
    SELECT selection.selection_source
      FROM draft_image_slot_selections AS selection
     WHERE selection.draft_id = candidate.draft_id
       AND selection.image_slot = candidate.image_slot
       AND selection.audience_code = candidate.audience_code
       AND selection.asset_id = candidate.asset_id
  ) AS selection_source,
  asset.storage_key,
  asset.asset_json,
  candidate.uploaded_at
`;

const DAILY_IMAGE_SET_COLUMNS = `
  content_version,
  fortune_date::text,
  lifecycle_revision,
  assets_json,
  slots_json
`;

const IMAGE_CACHE_PURGE_INTENT_COLUMNS = `
  purge_intent_id,
  content_version,
  fortune_date::text,
  asset_id,
  request_id,
  created_at,
  status,
  attempts,
  available_at,
  claimed_at,
  lease_expires_at,
  worker_id,
  attempt_token,
  last_error,
  processed_at
`;

function asIso(value: Date | string): string {
  return value instanceof Date ? value.toISOString() : new Date(value).toISOString();
}

function nullableIso(value: Date | string | null): string | null {
  return value === null ? null : asIso(value);
}

function mapImageCachePurgeIntent(row: ImageCachePurgeIntentRow): StoredImageCachePurgeIntent {
  return {
    assetId: row.asset_id,
    attemptToken: row.attempt_token,
    attempts: Number(row.attempts),
    availableAt: asIso(row.available_at),
    claimedAt: nullableIso(row.claimed_at),
    contentVersion: row.content_version,
    createdAt: asIso(row.created_at),
    fortuneDate: row.fortune_date,
    lastError: row.last_error,
    leaseExpiresAt: nullableIso(row.lease_expires_at),
    processedAt: nullableIso(row.processed_at),
    purgeIntentId: row.purge_intent_id,
    requestId: row.request_id,
    status: row.status,
    workerId: row.worker_id,
  };
}

function mapDraft(row: DraftRow): StoredDraft {
  return {
    draft: {
      createdAt: asIso(row.created_at),
      draftId: row.draft_id,
      draftRevision: Number(row.draft_revision),
      fortuneDate: row.fortune_date,
      modules: structuredClone(row.modules as DraftModules),
      state: "draft",
      updatedAt: asIso(row.updated_at),
    },
    submittedContentVersion: row.submitted_content_version,
  };
}

function mapVersion(row: VersionRow): StoredContentVersion {
  return {
    contentVersion: row.content_version,
    createdAt: asIso(row.created_at),
    draftId: row.draft_id,
    effectiveFrom: nullableIso(row.effective_from),
    effectiveTo: nullableIso(row.effective_to),
    fortuneDate: row.fortune_date,
    preflightChecks: structuredClone(row.preflight_checks as PreflightCheck[]),
    snapshot: structuredClone(row.snapshot as DraftModules),
    state: row.state,
  };
}

function mapProjection(row: ProjectionRow): LifecycleProjection {
  return {
    activeContentVersion: row.active_content_version,
    fortuneDate: row.fortune_date,
    revision: Number(row.lifecycle_revision),
  };
}

function mapEvidence(row: EvidenceRow): StoredMasterReviewEvidence {
  return {
    conclusion: row.conclusion,
    contentVersion: row.content_version,
    evidenceId: row.evidence_id,
    notes: row.notes,
    recordedAt: asIso(row.recorded_at),
    recordedRevision: Number(row.recorded_revision),
    references: structuredClone(row.references_json as StoredMasterReviewEvidence["references"]),
    reviewedAt: asIso(row.reviewed_at),
    reviewerDisplayName: row.reviewer_display_name,
  };
}

function mapAudit(row: AuditRow): StoredAuditEvent {
  return {
    action: row.action,
    actorId: row.actor_id,
    auditEventId: row.audit_event_id,
    contentVersion: row.content_version,
    fortuneDate: row.fortune_date,
    fromState: row.from_state,
    idempotencyKey: row.idempotency_key,
    occurredAt: asIso(row.occurred_at),
    reason: row.reason,
    requestId: row.request_id,
    toState: row.to_state,
  };
}

function mapDraftImageAsset(row: DraftImageAssetRow): StoredDraftImageAsset {
  const audience =
    row.audience_code === "legacy"
      ? undefined
      : row.audience_code === "adult_men"
        ? { code: "adult_men", label: "成年男性" }
        : row.audience_code === "adult_women"
          ? { code: "adult_women", label: "成年女性" }
          : row.audience_code === "adult_unisex"
            ? { code: "adult_unisex", label: "成人通用" }
            : row.audience_code === "adult_general"
              ? { code: "adult_general", label: "成年通用" }
              : undefined;
  return {
    asset: structuredClone(row.asset_json as StoredDraftImageAsset["asset"]),
    ...(audience === undefined ? {} : { audience }),
    draftId: row.draft_id,
    fortuneDate: row.fortune_date,
    imageSlot: row.image_slot,
    reviewLocked: row.review_locked,
    selectionSource: row.selection_source,
    selectedForSlot: row.selected_for_slot,
    storageKey: row.storage_key,
    uploadedAt: asIso(row.uploaded_at),
  };
}

function draftImageAudienceCode(
  audience: StoredDraftImageAsset["audience"] | StoredDraftImageSlotSelection["audience"],
): string {
  return audience?.code ?? "legacy";
}

function mapImageWithdrawal(row: ImageAssetWithdrawalRow): StoredImageAssetWithdrawalEvent {
  return {
    contentVersion: row.content_version,
    event: {
      assetId: row.asset_id,
      auditEventId: row.audit_event_id,
      reason: row.reason,
      withdrawalEventId: row.withdrawal_event_id,
      withdrawnAt: asIso(row.withdrawn_at),
    },
  };
}

function mapDailyImageSet(
  row: DailyImageSetRow,
  withdrawals: readonly ImageAssetWithdrawalRow[],
): StoredDailyImageSet {
  return projectDailyImageSet(
    {
      assets: structuredClone(row.assets_json as StoredDailyImageSet["assets"]),
      contentVersion: row.content_version,
      fortuneDate: row.fortune_date,
      lifecycleRevision: Number(row.lifecycle_revision),
      slots: structuredClone(row.slots_json as StoredDailyImageSet["slots"]),
      withdrawalEvents: [],
    },
    withdrawals.map((withdrawal) => mapImageWithdrawal(withdrawal).event),
  );
}

async function readWithdrawalRows(
  client: Pick<PoolClient, "query">,
  assets: StoredDailyImageSet["assets"],
): Promise<ImageAssetWithdrawalRow[]> {
  const assetIds = assets.map((asset) => asset.assetId);
  if (assetIds.length === 0) return [];
  const result = await client.query<ImageAssetWithdrawalRow>(IMAGE_WITHDRAWAL_ALIASES_SQL, [
    assetIds,
  ]);
  return result.rows;
}

async function rollback(client: PoolClient): Promise<void> {
  await client.query("ROLLBACK").catch(() => undefined);
}

class PostgresContentLifecycleTransaction implements ContentLifecycleTransaction {
  constructor(private readonly client: PoolClient) {}

  async findDraftImageAssetForUpdate(
    draftId: string,
    assetId: string,
  ): Promise<StoredDraftImageAsset | null> {
    const result = await this.client.query<DraftImageAssetRow>(
      `SELECT ${DRAFT_IMAGE_ASSET_COLUMNS}
         FROM draft_image_candidates AS candidate
         JOIN daily_image_assets AS asset USING (asset_id)
        WHERE candidate.draft_id = $1 AND candidate.asset_id = $2
        FOR UPDATE OF candidate, asset`,
      [draftId, assetId],
    );
    const row = result.rows[0];
    if (row === undefined) return null;
    return mapDraftImageAsset((await withCurrentImageInspections(this.client, [row]))[0]!);
  }

  async findDraftForUpdate(draftId: string): Promise<StoredDraft | null> {
    const result = await this.client.query<DraftRow>(
      `SELECT ${DRAFT_COLUMNS} FROM content_drafts WHERE draft_id = $1 FOR UPDATE`,
      [draftId],
    );
    const row = result.rows[0];
    return row === undefined ? null : mapDraft(row);
  }

  async hasRecordedColorBasisDecision(
    fortuneDate: string,
    decision: Parameters<ContentLifecycleTransaction["hasRecordedColorBasisDecision"]>[1],
  ): Promise<boolean> {
    const schema = await this.client.query<{ table_name: string | null }>(
      "SELECT to_regclass('day_color_basis_decisions') AS table_name",
    );
    if (schema.rows[0]?.table_name === null) return false;
    const result = await this.client.query<{ recorded: boolean }>(
      "SELECT EXISTS(SELECT 1 FROM day_color_basis_decisions WHERE decision_id=$1 AND fortune_date=$2 AND decision=$3::jsonb) AS recorded",
      [decision.decisionId, fortuneDate, JSON.stringify(decision)],
    );
    return result.rows[0]?.recorded === true;
  }

  async hasUnreadyOutfitSelection(draftId: string): Promise<boolean> {
    // Existing services may still be running during the additive migration.
    const schema = await this.client.query<{ table_name: string | null }>(
      "SELECT to_regclass('daily_outfit_uses') AS table_name",
    );
    if (schema.rows[0]?.table_name === null) return false;
    const result = await this.client.query<{ unready: boolean }>(
      `SELECT EXISTS(
      SELECT 1 FROM daily_outfit_uses usage JOIN content_drafts draft ON draft.draft_id=usage.draft_id
      WHERE usage.draft_id=$1 AND usage.plan_version IS NOT NULL AND usage.status IN ('reserved','replacement_required')
      AND (usage.status='replacement_required' OR usage.asset_id IS NULL OR NOT EXISTS (
        SELECT 1 FROM jsonb_array_elements(
          CASE WHEN usage.audience_code='legacy'
            THEN COALESCE(draft.modules #> '{visual_and_rights,looks}','[]'::jsonb)
            ELSE COALESCE((
              SELECT channel #> '{visual_and_rights,looks}'
              FROM jsonb_array_elements(COALESCE(draft.modules->'audience_channels','[]'::jsonb)) channel
              WHERE channel #>> '{audience,code}'=usage.audience_code
            ),'[]'::jsonb)
          END
        ) look
        JOIN draft_image_slot_selections selection ON selection.draft_id=draft.draft_id
          AND selection.image_slot=usage.image_slot
          AND selection.audience_code=usage.audience_code
          AND selection.asset_id=usage.asset_id
        WHERE look->>'imageSlot'=usage.image_slot AND look->>'coverAssetId'=usage.asset_id
      ))) AS unready`,
      [draftId],
    );
    return (
      result.rows[0]?.unready === true || (await hasUnreadyInspectedOutfit(this.client, draftId))
    );
  }

  async findIdempotency(
    operation: IdempotencyOperation,
    resourceId: string,
    idempotencyKey: string,
  ): Promise<StoredLifecycleIdempotency | null> {
    const result = await this.client.query<IdempotencyRow>(
      `SELECT operation, resource_id, idempotency_key, request_hash, response_json
         FROM content_lifecycle_idempotency
        WHERE operation = $1 AND resource_id = $2 AND idempotency_key = $3`,
      [operation, resourceId, idempotencyKey],
    );
    const row = result.rows[0];
    return row === undefined
      ? null
      : {
          idempotencyKey: row.idempotency_key,
          operation: row.operation,
          requestHash: row.request_hash,
          resourceId: row.resource_id,
          response: structuredClone(row.response_json),
        };
  }

  async findVersion(contentVersion: string): Promise<StoredContentVersion | null> {
    const result = await this.client.query<VersionRow>(
      `SELECT ${VERSION_COLUMNS} FROM content_versions WHERE content_version = $1`,
      [contentVersion],
    );
    const row = result.rows[0];
    return row === undefined ? null : mapVersion(row);
  }

  async findDailyImageSetForUpdate(contentVersion: string): Promise<StoredDailyImageSet | null> {
    const result = await this.client.query<DailyImageSetRow>(
      `SELECT ${DAILY_IMAGE_SET_COLUMNS}
         FROM daily_image_sets
        WHERE content_version = $1
        FOR UPDATE`,
      [contentVersion],
    );
    const row = result.rows[0];
    if (row === undefined) return null;
    return mapDailyImageSet(
      row,
      await readWithdrawalRows(this.client, row.assets_json as StoredDailyImageSet["assets"]),
    );
  }

  async listActiveDailyImageSetsReferencingAssetForUpdate(
    assetId: string,
  ): Promise<StoredDailyImageSet[]> {
    const result = await this.client.query<DailyImageSetRow>(
      `SELECT image_set.assets_json,
              image_set.content_version,
              image_set.fortune_date::text,
              image_set.lifecycle_revision,
              image_set.slots_json
         FROM content_lifecycle_days AS day
         JOIN content_versions AS version
           ON version.content_version = day.active_content_version
          AND version.fortune_date = day.fortune_date
          AND version.state = 'published'
         JOIN daily_image_sets AS image_set
           ON image_set.content_version = version.content_version
          AND image_set.fortune_date = version.fortune_date
        WHERE EXISTS (
          SELECT 1
            FROM jsonb_array_elements(image_set.assets_json) AS listed(asset)
           WHERE listed.asset ->> 'sha256' = (SELECT sha256 FROM daily_image_assets WHERE asset_id=$1)
        )
        ORDER BY image_set.fortune_date, image_set.content_version
        FOR UPDATE OF day, image_set`,
      [assetId],
    );
    const imageSets: StoredDailyImageSet[] = [];
    for (const row of result.rows) {
      imageSets.push(
        mapDailyImageSet(
          row,
          await readWithdrawalRows(this.client, row.assets_json as StoredDailyImageSet["assets"]),
        ),
      );
    }
    return imageSets;
  }

  async listGloballyWithdrawnAssetIds(assetIds: readonly string[]): Promise<string[]> {
    return withdrawnImageAssetIds(this.client, assetIds);
  }

  async listImageAssetReferences(assetId: string) {
    const result = await this.client.query<{
      asset_id: string;
      content_version: string;
      fortune_date: string;
    }>(
      `SELECT DISTINCT image_set.content_version, image_set.fortune_date::text, asset.asset_id
       FROM daily_image_assets asset JOIN daily_image_sets image_set
         ON EXISTS (SELECT 1 FROM jsonb_array_elements(image_set.assets_json) listed
                    WHERE listed->>'assetId'=asset.asset_id)
       WHERE asset.sha256=(SELECT sha256 FROM daily_image_assets WHERE asset_id=$1)
       ORDER BY fortune_date, content_version, asset_id`,
      [assetId],
    );
    return result.rows.map((row) => ({
      assetId: row.asset_id,
      contentVersion: row.content_version,
      fortuneDate: row.fortune_date,
    }));
  }

  async listDraftImageAssets(draftId: string): Promise<StoredDraftImageAsset[]> {
    const result = await this.client.query<DraftImageAssetRow>(
      `SELECT ${DRAFT_IMAGE_ASSET_COLUMNS}
         FROM draft_image_candidates AS candidate
         JOIN daily_image_assets AS asset USING (asset_id)
        WHERE candidate.draft_id = $1
        ORDER BY candidate.uploaded_at, candidate.asset_id`,
      [draftId],
    );
    return (await withCurrentImageInspections(this.client, result.rows)).map(mapDraftImageAsset);
  }

  async getOrCreateProjectionForUpdate(fortuneDate: string): Promise<LifecycleProjection> {
    await this.client.query(
      `INSERT INTO content_lifecycle_days (fortune_date, lifecycle_revision)
       VALUES ($1::date, 0)
       ON CONFLICT (fortune_date) DO NOTHING`,
      [fortuneDate],
    );
    const result = await this.client.query<ProjectionRow>(
      `SELECT fortune_date::text, lifecycle_revision, active_content_version
         FROM content_lifecycle_days
        WHERE fortune_date = $1::date
        FOR UPDATE`,
      [fortuneDate],
    );
    const row = result.rows[0];
    if (row === undefined) throw new Error("Lifecycle projection disappeared after creation");
    return mapProjection(row);
  }

  async insertAuditEvent(event: StoredAuditEvent): Promise<void> {
    await this.client.query(
      `INSERT INTO content_lifecycle_audit_events (
         audit_event_id, action, occurred_at, request_id, fortune_date,
         content_version, actor_id, reason, from_state, to_state,
         idempotency_key, retain_until
       ) VALUES (
         $1, $2, $3::timestamptz, $4, $5::date,
         $6, $7, $8, $9, $10,
         $11, $3::timestamptz + interval '365 days'
       )`,
      [
        event.auditEventId,
        event.action,
        event.occurredAt,
        event.requestId,
        event.fortuneDate,
        event.contentVersion,
        event.actorId,
        event.reason,
        event.fromState,
        event.toState,
        event.idempotencyKey,
      ],
    );
  }

  async insertCachePurgeIntent(intent: StoredCachePurgeIntent): Promise<void> {
    await this.client.query(
      `INSERT INTO image_cache_purge_intents (
         purge_intent_id, content_version, fortune_date, asset_id, request_id, created_at,
         status, attempts, available_at
       ) VALUES ($1, $2, $3::date, $4, $5, $6::timestamptz, 'pending', 0, $6::timestamptz)`,
      [
        intent.purgeIntentId,
        intent.contentVersion,
        intent.fortuneDate,
        intent.assetId,
        intent.requestId,
        intent.createdAt,
      ],
    );
  }

  async insertDailyImageSet(imageSet: StoredDailyImageSet): Promise<void> {
    await this.client.query(
      `INSERT INTO daily_image_sets (
         content_version, fortune_date, lifecycle_revision, assets_json, slots_json, created_at
       ) VALUES ($1, $2::date, $3, $4::jsonb, $5::jsonb, clock_timestamp())`,
      [
        imageSet.contentVersion,
        imageSet.fortuneDate,
        imageSet.lifecycleRevision,
        JSON.stringify(imageSet.assets),
        JSON.stringify(imageSet.slots),
      ],
    );
  }

  async insertDraft(stored: StoredDraft): Promise<void> {
    const { draft } = stored;
    await this.client.query(
      `INSERT INTO content_drafts (
         draft_id, fortune_date, draft_revision, modules, submitted_content_version,
         created_at, updated_at, submitted_at
       ) VALUES ($1, $2::date, $3, $4::jsonb, $5, $6::timestamptz, $7::timestamptz, NULL)`,
      [
        draft.draftId,
        draft.fortuneDate,
        draft.draftRevision,
        JSON.stringify(draft.modules),
        stored.submittedContentVersion,
        draft.createdAt,
        draft.updatedAt,
      ],
    );
  }

  async insertDraftImageAsset(candidate: StoredDraftImageAsset): Promise<void> {
    await this.client.query(
      `INSERT INTO daily_image_assets (
         asset_id, storage_key, sha256, asset_json, uploaded_at
       ) VALUES ($1, $2, $3, $4::jsonb, $5::timestamptz)
       ON CONFLICT (asset_id) DO NOTHING`,
      [
        candidate.asset.assetId,
        candidate.storageKey,
        candidate.asset.sha256,
        JSON.stringify(candidate.asset),
        candidate.uploadedAt,
      ],
    );
    const association = await this.client.query(
      `INSERT INTO draft_image_candidates (
         draft_id, asset_id, fortune_date, image_slot, audience_code, review_locked, uploaded_at
       )
       SELECT $1, asset_id, $2::date, $3, $4, $5, $6::timestamptz
         FROM daily_image_assets
        WHERE asset_id = $7
          AND storage_key = $8
          AND sha256 = $9
          AND asset_json = $10::jsonb`,
      [
        candidate.draftId,
        candidate.fortuneDate,
        candidate.imageSlot,
        draftImageAudienceCode(candidate.audience),
        candidate.reviewLocked === true,
        candidate.uploadedAt,
        candidate.asset.assetId,
        candidate.storageKey,
        candidate.asset.sha256,
        JSON.stringify(candidate.asset),
      ],
    );
    if (association.rowCount !== 1) {
      throw new Error("Image asset identity collided with different authoritative metadata");
    }
  }

  async insertEvidence(evidence: StoredMasterReviewEvidence): Promise<void> {
    await this.client.query(
      `INSERT INTO master_review_evidence (
         evidence_id, content_version, reviewer_display_name, reviewed_at,
         conclusion, notes, references_json, recorded_at, recorded_revision
       ) VALUES ($1, $2, $3, $4::timestamptz, $5, $6, $7::jsonb, $8::timestamptz, $9)`,
      [
        evidence.evidenceId,
        evidence.contentVersion,
        evidence.reviewerDisplayName,
        evidence.reviewedAt,
        evidence.conclusion,
        evidence.notes,
        JSON.stringify(evidence.references),
        evidence.recordedAt,
        evidence.recordedRevision,
      ],
    );
  }

  async insertIdempotency(record: StoredLifecycleIdempotency): Promise<void> {
    await this.client.query(
      `INSERT INTO content_lifecycle_idempotency (
         operation, resource_id, idempotency_key, request_hash, response_json, created_at
       ) VALUES ($1, $2, $3, $4, $5::jsonb, clock_timestamp())`,
      [
        record.operation,
        record.resourceId,
        record.idempotencyKey,
        record.requestHash,
        JSON.stringify(record.response),
      ],
    );
  }

  async insertImageAssetWithdrawalEvent(
    withdrawal: StoredImageAssetWithdrawalEvent,
  ): Promise<void> {
    await this.client.query(
      `INSERT INTO image_asset_withdrawal_events (
         withdrawal_event_id, content_version, asset_id, reason, withdrawn_at, audit_event_id
       ) VALUES ($1, $2, $3, $4, $5::timestamptz, $6)`,
      [
        withdrawal.event.withdrawalEventId,
        withdrawal.contentVersion,
        withdrawal.event.assetId,
        withdrawal.event.reason,
        withdrawal.event.withdrawnAt,
        withdrawal.event.auditEventId,
      ],
    );
    await markWithdrawnOutfitReservations(
      this.client,
      withdrawal.event.assetId,
      withdrawal.event.auditEventId,
      withdrawal.event.withdrawnAt,
    );
    await syncOutfitDeliveryAfterWithdrawal(
      this.client,
      withdrawal.event.assetId,
      withdrawal.event.auditEventId,
      withdrawal.event.withdrawnAt,
      (version) => this.findDailyImageSetForUpdate(version),
    );
  }

  async insertVersion(version: StoredContentVersion): Promise<void> {
    await this.client.query(
      `INSERT INTO content_versions (
         content_version, draft_id, fortune_date, state, snapshot,
         preflight_checks, created_at, effective_from, effective_to
       ) VALUES (
         $1, $2, $3::date, $4, $5::jsonb,
         $6::jsonb, $7::timestamptz, $8::timestamptz, $9::timestamptz
       )`,
      [
        version.contentVersion,
        version.draftId,
        version.fortuneDate,
        version.state,
        JSON.stringify(version.snapshot),
        JSON.stringify(version.preflightChecks),
        version.createdAt,
        version.effectiveFrom,
        version.effectiveTo,
      ],
    );
  }

  async listEvidence(contentVersion: string): Promise<StoredMasterReviewEvidence[]> {
    const result = await this.client.query<EvidenceRow>(
      `SELECT ${EVIDENCE_COLUMNS}
         FROM master_review_evidence
        WHERE content_version = $1
        ORDER BY recorded_revision`,
      [contentVersion],
    );
    return result.rows.map(mapEvidence);
  }

  async lockIdempotency(
    operation: IdempotencyOperation,
    resourceId: string,
    idempotencyKey: string,
  ): Promise<void> {
    await this.client.query("SELECT pg_advisory_xact_lock(hashtextextended($1, 0))", [
      `content-lifecycle:${operation}:${resourceId}:${idempotencyKey}`,
    ]);
  }

  async lockImageAssetWithdrawal(assetId: string): Promise<boolean> {
    // Lock every referencing day before any asset or image-set row. Besides
    // publication, purge-intent foreign keys touch these other image sets.
    await this.client.query(
      `SELECT day.fortune_date FROM content_lifecycle_days day
       WHERE day.fortune_date IN (
         SELECT image_set.fortune_date FROM daily_image_sets image_set
         WHERE EXISTS (SELECT 1 FROM jsonb_array_elements(image_set.assets_json) asset
           WHERE asset->>'sha256'=(SELECT sha256 FROM daily_image_assets WHERE asset_id=$1))
       ) ORDER BY day.fortune_date FOR UPDATE`,
      [assetId],
    );
    return (await lockImageFileAliases(this.client, [assetId], "update")).length > 0;
  }

  async markDraftSubmitted(
    draftId: string,
    contentVersion: string,
    submittedAt: string,
    operator?: { actorId: string; requestId: string },
  ): Promise<void> {
    const result = await this.client.query(
      `UPDATE content_drafts
          SET submitted_content_version = $1,
              submitted_at = $2::timestamptz
        WHERE draft_id = $3
          AND submitted_content_version IS NULL`,
      [contentVersion, submittedAt, draftId],
    );
    if (result.rowCount !== 1) throw new Error("Draft submission lost its transaction lock");
    await bindFrozenOutfitUses(this.client, draftId, contentVersion, submittedAt, operator);
  }

  async cloneOutfitReservations(input: {
    sourceDraftId: string;
    targetDraftId: string;
    actorId: string;
    requestId: string;
    reason: string;
    occurredAt: string;
  }): Promise<void> {
    await cloneOutfitReservations(this.client, input.sourceDraftId, input.targetDraftId, input);
  }

  async selectDraftImageAssetForSlot(selection: StoredDraftImageSlotSelection): Promise<void> {
    const result = await this.client.query(
      `INSERT INTO draft_image_slot_selections (
         draft_id, image_slot, audience_code, asset_id, selection_revision, selection_source,
         source_job_id, actor_id, reason, request_id, selected_at
       ) VALUES ($1, $2, $3, $4, 1, $5, NULL, $6, $7, $8, $9)
       ON CONFLICT (draft_id, image_slot, audience_code) DO UPDATE
         SET asset_id = EXCLUDED.asset_id,
             selection_revision = draft_image_slot_selections.selection_revision + 1,
             selection_source = EXCLUDED.selection_source,
             source_job_id = NULL,
             actor_id = EXCLUDED.actor_id,
             reason = EXCLUDED.reason,
             request_id = EXCLUDED.request_id,
             selected_at = EXCLUDED.selected_at`,
      [
        selection.draftId,
        selection.imageSlot,
        draftImageAudienceCode(selection.audience),
        selection.assetId,
        selection.selectionSource,
        selection.actorId,
        selection.reason,
        selection.requestId,
        selection.selectedAt,
      ],
    );
    if (result.rowCount !== 1) throw new Error("Draft image slot selection was not stored");
  }

  async updateDraft(stored: StoredDraft): Promise<void> {
    const { draft } = stored;
    const result = await this.client.query(
      `UPDATE content_drafts
          SET draft_revision = $1,
              modules = $2::jsonb,
              updated_at = $3::timestamptz
        WHERE draft_id = $4
          AND submitted_content_version IS NULL`,
      [draft.draftRevision, JSON.stringify(draft.modules), draft.updatedAt, draft.draftId],
    );
    if (result.rowCount !== 1) throw new Error("Draft update lost its transaction lock");
  }

  async updateDraftImageAsset(candidate: StoredDraftImageAsset): Promise<void> {
    const result = await this.client.query(
      `UPDATE daily_image_assets AS asset
          SET asset_json = $1::jsonb
        WHERE asset.asset_id = $2
          AND EXISTS (
            SELECT 1
              FROM draft_image_candidates AS association
             WHERE association.draft_id = $3
               AND association.asset_id = asset.asset_id
               AND association.review_locked = false
          )`,
      [JSON.stringify(candidate.asset), candidate.asset.assetId, candidate.draftId],
    );
    if (result.rowCount !== 1) throw new Error("Draft image asset disappeared during review");
  }

  async updateDailyImageSet(imageSet: StoredDailyImageSet): Promise<void> {
    const result = await this.client.query(
      `UPDATE daily_image_sets
          SET lifecycle_revision = $1,
              slots_json = $2::jsonb
        WHERE content_version = $3`,
      [imageSet.lifecycleRevision, JSON.stringify(imageSet.slots), imageSet.contentVersion],
    );
    if (result.rowCount !== 1) throw new Error("Daily image set disappeared during withdrawal");
  }

  async updateProjection(projection: LifecycleProjection): Promise<void> {
    const result = await this.client.query(
      `UPDATE content_lifecycle_days
          SET lifecycle_revision = $1,
              active_content_version = $2
        WHERE fortune_date = $3::date
          AND lifecycle_revision = $1::bigint - 1`,
      [projection.revision, projection.activeContentVersion, projection.fortuneDate],
    );
    if (result.rowCount !== 1)
      throw new Error("Lifecycle revision changed inside locked transaction");
  }

  async updateVersionState(
    contentVersion: string,
    state: Exclude<ContentState, "draft">,
  ): Promise<void> {
    const result = await this.client.query(
      "UPDATE content_versions SET state = $1 WHERE content_version = $2",
      [state, contentVersion],
    );
    if (result.rowCount !== 1) throw new Error("Content version disappeared during transition");
  }
}

export class PostgresContentLifecycleStore implements ContentLifecycleStore, ImageCachePurgeStore {
  constructor(private readonly pool: Pool) {}

  async claimNextImageCachePurgeIntent(input: {
    readonly attemptToken: string;
    readonly claimedAt: string;
    readonly leaseExpiresAt: string;
    readonly workerId: string;
  }): Promise<StoredImageCachePurgeIntent | null> {
    const client = await this.pool.connect();
    try {
      await client.query("BEGIN");
      const result = await client.query<ImageCachePurgeIntentRow>(
        `WITH candidate AS (
           SELECT purge_intent_id AS candidate_purge_intent_id
             FROM image_cache_purge_intents
            WHERE (
              status = 'pending' AND available_at <= $1::timestamptz
            ) OR (
              status = 'processing' AND lease_expires_at <= $1::timestamptz
            )
            ORDER BY
              CASE WHEN status = 'processing' THEN lease_expires_at ELSE available_at END,
              created_at,
              purge_intent_id
            FOR UPDATE SKIP LOCKED
            LIMIT 1
         )
         UPDATE image_cache_purge_intents AS intent
            SET status = 'processing',
                attempts = intent.attempts + 1,
                claimed_at = $1::timestamptz,
                lease_expires_at = $2::timestamptz,
                worker_id = $3,
                attempt_token = $4
           FROM candidate
          WHERE intent.purge_intent_id = candidate.candidate_purge_intent_id
        RETURNING ${IMAGE_CACHE_PURGE_INTENT_COLUMNS}`,
        [input.claimedAt, input.leaseExpiresAt, input.workerId, input.attemptToken],
      );
      await client.query("COMMIT");
      const row = result.rows[0];
      return row === undefined ? null : mapImageCachePurgeIntent(row);
    } catch (error) {
      await rollback(client);
      throw error;
    } finally {
      client.release();
    }
  }

  async completeImageCachePurgeIntent(input: {
    readonly attemptToken: string;
    readonly completedAt: string;
    readonly purgeIntentId: string;
    readonly workerId: string;
  }): Promise<StoredImageCachePurgeIntent | null> {
    const result = await this.pool.query<ImageCachePurgeIntentRow>(
      `UPDATE image_cache_purge_intents
          SET status = 'completed',
              claimed_at = NULL,
              lease_expires_at = NULL,
              worker_id = NULL,
              attempt_token = NULL,
              processed_at = $1::timestamptz
        WHERE purge_intent_id = $2
          AND status = 'processing'
          AND worker_id = $3
          AND attempt_token = $4
      RETURNING ${IMAGE_CACHE_PURGE_INTENT_COLUMNS}`,
      [input.completedAt, input.purgeIntentId, input.workerId, input.attemptToken],
    );
    const row = result.rows[0];
    return row === undefined ? null : mapImageCachePurgeIntent(row);
  }

  async recordImageCachePurgeFailure(input: {
    readonly attemptToken: string;
    readonly error: string;
    readonly failedAt: string;
    readonly purgeIntentId: string;
    readonly retryAt: string;
    readonly workerId: string;
  }): Promise<StoredImageCachePurgeIntent | null> {
    const result = await this.pool.query<ImageCachePurgeIntentRow>(
      `UPDATE image_cache_purge_intents
          SET status = 'pending',
              available_at = $1::timestamptz,
              claimed_at = NULL,
              lease_expires_at = NULL,
              worker_id = NULL,
              attempt_token = NULL,
              last_error = $2
        WHERE purge_intent_id = $3
          AND status = 'processing'
          AND worker_id = $4
          AND attempt_token = $5
      RETURNING ${IMAGE_CACHE_PURGE_INTENT_COLUMNS}`,
      [input.retryAt, input.error, input.purgeIntentId, input.workerId, input.attemptToken],
    );
    const row = result.rows[0];
    return row === undefined ? null : mapImageCachePurgeIntent(row);
  }

  private async repeatableRead<T>(work: (client: PoolClient) => Promise<T>): Promise<T> {
    const client = await this.pool.connect();
    try {
      await client.query("BEGIN TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY");
      const result = await work(client);
      await client.query("COMMIT");
      return result;
    } catch (error) {
      await rollback(client);
      throw error;
    } finally {
      client.release();
    }
  }

  async findDraft(draftId: string): Promise<ContentDraft | null> {
    const result = await this.pool.query<DraftRow>(
      `SELECT ${DRAFT_COLUMNS}
         FROM content_drafts
        WHERE draft_id = $1 AND submitted_content_version IS NULL`,
      [draftId],
    );
    const row = result.rows[0];
    return row === undefined ? null : mapDraft(row).draft;
  }

  readDraftImageAssetView(draftId: string): Promise<DraftImageAssetReadView | null> {
    return this.repeatableRead(async (client) => {
      const draftResult = await client.query<DraftRow>(
        `SELECT ${DRAFT_COLUMNS}
           FROM content_drafts
          WHERE draft_id = $1 AND submitted_content_version IS NULL`,
        [draftId],
      );
      const draftRow = draftResult.rows[0];
      if (draftRow === undefined) return null;
      const candidateResult = await client.query<DraftImageAssetRow>(
        `SELECT ${DRAFT_IMAGE_ASSET_COLUMNS}
           FROM draft_image_candidates AS candidate
           JOIN daily_image_assets AS asset USING (asset_id)
          WHERE candidate.draft_id = $1
          ORDER BY candidate.uploaded_at, candidate.asset_id`,
        [draftId],
      );
      return {
        candidates: (await withCurrentImageInspections(client, candidateResult.rows)).map(
          mapDraftImageAsset,
        ),
        draft: mapDraft(draftRow).draft,
      };
    });
  }

  async listDraftImageAssets(draftId: string): Promise<StoredDraftImageAsset[]> {
    const result = await this.pool.query<DraftImageAssetRow>(
      `SELECT ${DRAFT_IMAGE_ASSET_COLUMNS}
         FROM draft_image_candidates AS candidate
         JOIN daily_image_assets AS asset USING (asset_id)
        WHERE candidate.draft_id = $1
        ORDER BY candidate.uploaded_at, candidate.asset_id`,
      [draftId],
    );
    return (await withCurrentImageInspections(this.pool, result.rows)).map(mapDraftImageAsset);
  }

  readDailyImageSet(contentVersion: string): Promise<StoredDailyImageSet | null> {
    return this.repeatableRead(async (client) => {
      const result = await client.query<DailyImageSetRow>(
        `SELECT ${DAILY_IMAGE_SET_COLUMNS}
           FROM daily_image_sets
          WHERE content_version = $1`,
        [contentVersion],
      );
      const row = result.rows[0];
      if (row === undefined) return null;
      return mapDailyImageSet(
        row,
        await readWithdrawalRows(client, row.assets_json as StoredDailyImageSet["assets"]),
      );
    });
  }

  readDailyImageSetView(contentVersion: string): Promise<DailyImageSetReadView | null> {
    return this.repeatableRead(async (client) => {
      const imageSetResult = await client.query<DailyImageSetRow>(
        `SELECT ${DAILY_IMAGE_SET_COLUMNS}
           FROM daily_image_sets
          WHERE content_version = $1`,
        [contentVersion],
      );
      const imageSetRow = imageSetResult.rows[0];
      if (imageSetRow === undefined) return null;
      const projectionResult = await client.query<ProjectionRow>(
        `SELECT fortune_date::text, lifecycle_revision, active_content_version
           FROM content_lifecycle_days
          WHERE fortune_date = $1::date`,
        [imageSetRow.fortune_date],
      );
      const projectionRow = projectionResult.rows[0];
      if (projectionRow === undefined) {
        throw new Error(`Lifecycle projection missing for ${contentVersion}`);
      }
      return {
        imageSet: mapDailyImageSet(
          imageSetRow,
          await readWithdrawalRows(
            client,
            imageSetRow.assets_json as StoredDailyImageSet["assets"],
          ),
        ),
        projection: mapProjection(projectionRow),
      };
    });
  }

  async readImageAsset(assetId: string): Promise<StoredImageAsset | null> {
    const result = await this.pool.query<{
      asset_json: unknown;
      storage_key: string;
      uploaded_at: Date | string;
    }>("SELECT asset_json,storage_key,uploaded_at FROM daily_image_assets WHERE asset_id=$1", [
      assetId,
    ]);
    const row = result.rows[0];
    if (!row) return null;
    if (!isAdminImageAsset(row.asset_json))
      throw new Error("Stored image asset violates its contract");
    return {
      asset: row.asset_json,
      storageKey: row.storage_key,
      uploadedAt: new Date(row.uploaded_at).toISOString(),
    };
  }

  async readPublicImageAsset(assetId: string): Promise<StoredDraftImageAsset | null> {
    return this.repeatableRead(async (client) => {
      const candidateResult = await client.query<DraftImageAssetRow>(
        `SELECT ${DRAFT_IMAGE_ASSET_COLUMNS}
           FROM draft_image_candidates AS candidate
           JOIN daily_image_assets AS asset USING (asset_id)
          WHERE candidate.asset_id = $1
          ORDER BY candidate.uploaded_at, candidate.draft_id
          LIMIT 1`,
        [assetId],
      );
      const candidateRow = candidateResult.rows[0];
      if (candidateRow === undefined) return null;

      const imageSetResult = await client.query<DailyImageSetRow>(
        `SELECT image_set.assets_json,
                image_set.content_version,
                image_set.fortune_date::text,
                image_set.lifecycle_revision,
                image_set.slots_json
           FROM daily_image_sets AS image_set
           JOIN content_versions AS version
             ON version.content_version = image_set.content_version
            AND version.fortune_date = image_set.fortune_date
           JOIN content_lifecycle_days AS day
             ON day.fortune_date = image_set.fortune_date
            AND day.active_content_version = image_set.content_version
          WHERE version.state = 'published'
            AND EXISTS (
              SELECT 1
                FROM jsonb_array_elements(image_set.assets_json) AS listed(asset)
               WHERE listed.asset ->> 'assetId' = $1
            )
          ORDER BY image_set.fortune_date, image_set.content_version`,
        [assetId],
      );
      for (const imageSetRow of imageSetResult.rows) {
        const imageSet = mapDailyImageSet(
          imageSetRow,
          await readWithdrawalRows(
            client,
            imageSetRow.assets_json as StoredDailyImageSet["assets"],
          ),
        );
        if (isDeliveredImageAsset(imageSet, assetId)) {
          return mapDraftImageAsset(candidateRow);
        }
      }
      return null;
    });
  }

  async listAuditEvents(input: {
    readonly contentVersion: string | null;
    readonly cursor: AuditCursor | null;
    readonly fortuneDate: string | null;
    readonly limit: number;
  }): Promise<{ readonly items: StoredAuditEvent[]; readonly hasMore: boolean }> {
    const result = await this.pool.query<AuditRow>(
      `SELECT
         audit_event_id, action, occurred_at, request_id, fortune_date::text,
         content_version, actor_id, reason, from_state, to_state, idempotency_key
       FROM content_lifecycle_audit_events
       WHERE ($1::date IS NULL OR fortune_date = $1::date)
         AND ($2::text IS NULL OR content_version = $2)
         AND (
           $3::timestamptz IS NULL
           OR (occurred_at, audit_event_id) < ($3::timestamptz, $4::text)
         )
       ORDER BY occurred_at DESC, audit_event_id DESC
       LIMIT $5`,
      [
        input.fortuneDate,
        input.contentVersion,
        input.cursor?.occurredAt ?? null,
        input.cursor?.auditEventId ?? null,
        input.limit + 1,
      ],
    );
    return {
      hasMore: result.rows.length > input.limit,
      items: result.rows.slice(0, input.limit).map(mapAudit),
    };
  }

  async listDrafts(fortuneDate: string | null): Promise<ContentDraftSummary[]> {
    const result = await this.pool.query<DraftRow>(
      `SELECT ${DRAFT_COLUMNS}
         FROM content_drafts
        WHERE submitted_content_version IS NULL
          AND ($1::date IS NULL OR fortune_date = $1::date)
        ORDER BY updated_at DESC, draft_id DESC`,
      [fortuneDate],
    );
    return result.rows.map((row) => {
      const {
        createdAt,
        draftId,
        draftRevision,
        fortuneDate: date,
        state,
        updatedAt,
      } = mapDraft(row).draft;
      return { createdAt, draftId, draftRevision, fortuneDate: date, state, updatedAt };
    });
  }

  readVersionListView(fortuneDate: string): Promise<ContentVersionListReadView> {
    return this.repeatableRead(async (client) => {
      const versionsResult = await client.query<VersionRow>(
        `SELECT ${VERSION_COLUMNS}
           FROM content_versions
          WHERE fortune_date = $1::date
          ORDER BY created_at DESC, content_version DESC`,
        [fortuneDate],
      );
      const projectionResult = await client.query<ProjectionRow>(
        `SELECT fortune_date::text, lifecycle_revision, active_content_version
           FROM content_lifecycle_days
          WHERE fortune_date = $1::date`,
        [fortuneDate],
      );
      const projection = projectionResult.rows[0];
      return {
        projection: projection === undefined ? null : mapProjection(projection),
        versions: versionsResult.rows.map(mapVersion),
      };
    });
  }

  readVersionView(contentVersion: string): Promise<ContentVersionReadView | null> {
    return this.repeatableRead(async (client) => {
      const versionResult = await client.query<VersionRow>(
        `SELECT ${VERSION_COLUMNS} FROM content_versions WHERE content_version = $1`,
        [contentVersion],
      );
      const versionRow = versionResult.rows[0];
      if (versionRow === undefined) return null;

      const projectionResult = await client.query<ProjectionRow>(
        `SELECT fortune_date::text, lifecycle_revision, active_content_version
           FROM content_lifecycle_days
          WHERE fortune_date = $1::date`,
        [versionRow.fortune_date],
      );
      const projectionRow = projectionResult.rows[0];
      if (projectionRow === undefined) {
        throw new Error(`Lifecycle projection missing for ${contentVersion}`);
      }
      const evidenceResult = await client.query<EvidenceRow>(
        `SELECT ${EVIDENCE_COLUMNS}
           FROM master_review_evidence
          WHERE content_version = $1
          ORDER BY recorded_revision`,
        [contentVersion],
      );
      const imageSetResult = await client.query<DailyImageSetRow>(
        `SELECT ${DAILY_IMAGE_SET_COLUMNS}
           FROM daily_image_sets
          WHERE content_version = $1`,
        [contentVersion],
      );
      const imageSetRow = imageSetResult.rows[0];
      return {
        evidence: evidenceResult.rows.map(mapEvidence),
        imageSet:
          imageSetRow === undefined
            ? null
            : mapDailyImageSet(
                imageSetRow,
                await readWithdrawalRows(
                  client,
                  imageSetRow.assets_json as StoredDailyImageSet["assets"],
                ),
              ),
        projection: mapProjection(projectionRow),
        version: mapVersion(versionRow),
      };
    });
  }

  async transaction<T>(work: (transaction: ContentLifecycleTransaction) => Promise<T>): Promise<T> {
    const client = await this.pool.connect();
    try {
      await client.query("BEGIN");
      const result = await work(new PostgresContentLifecycleTransaction(client));
      await client.query("COMMIT");
      return result;
    } catch (error) {
      await rollback(client);
      throw error;
    } finally {
      client.release();
    }
  }
}
