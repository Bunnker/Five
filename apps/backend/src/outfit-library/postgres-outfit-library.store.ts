import { OUTFIT_USE_JSON } from "./postgres-outfit-use-json";
import { resolveOutfitSelectionChannel } from "./outfit-selection-channel";
import { withCurrentImageInspections } from "./postgres-image-inspection-projection";
import { randomUUID } from "node:crypto";
import { resolveDayColorBasis } from "../calendar/day-color-basis";

import type { components } from "@five/api-contract";
import { isAdminImageAsset } from "@five/api-contract/runtime";
import type { Pool, PoolClient } from "pg";

import {
  INITIAL_OUTFIT_AUDIENCE,
  isFreshOutfitGenerationUsable,
  imageReuseReasons,
  imageMatchesElementFilters,
  outfitHash,
  outfitPlanSignature,
} from "./outfit-library.rules";
import type { OutfitLibraryRepository } from "./outfit-library.repository";
import {
  OutfitLibraryCursor,
  outfitEtag,
  type OutfitCursorPosition,
} from "./outfit-library.tokens";
import type {
  DailyOutfitUse,
  DayOutfitSelectionRead,
  LibraryFailure,
  LibraryListFilters,
  LibraryPage,
  LibraryResult,
  LibraryWriteContext,
  OutfitImageProfile,
  OutfitImageProfileVersion,
  OutfitPlan,
  OutfitTemplate,
  OutfitTemplateVersion,
} from "./outfit-library.types";
import { isOutfitSchema } from "./outfit-library.validation";
import {
  outfitCandidateSnapshot,
  outfitCandidateCanBeSelected,
  outfitCandidateCanBeSavedPending,
  OUTFIT_ROTATION_POLICY,
  rankOutfitCandidates,
  type OutfitSibling,
  type OutfitUseEvidence,
  type SelectableOutfitImage,
} from "./outfit-selection";
import { inspectOutfitProjection } from "./outfit-plan-projection";
import { outfitSlotSnapshot } from "./outfit-slot-snapshot";
import {
  readSlotSelection,
  selectOutfitAsset,
  projectReadyOutfits,
} from "./postgres-outfit-generation-completion";
import { OUTFIT_PLAN_PROMPT_VERSION } from "./outfit-image-prompt";
import { readOutfitPublicationReceipts, withPublishedAssets } from "./outfit-publication-receipts";

type Reader = Pool | PoolClient;
type WritableSchema =
  "OutfitTemplate" | "OutfitPlan" | "OutfitImageProfile" | "DayOutfitSelectionResult";
type StoredTime = Date | string;
type Audit = {
  kind: "template" | "plan" | "image" | "use";
  id: string;
  revision: number;
  action: string;
  reason: string;
  snapshot?: unknown;
};
type WriteReady<T> = {
  kind: "ok";
  value: T;
  etag: string | null;
  audit: Audit;
  accepted?: boolean;
};

function iso(value: StoredTime): string {
  return (value instanceof Date ? value : new Date(value)).toISOString();
}

function ready<T>(value: T, etag: string | null = null): LibraryResult<T> {
  return { kind: "ok", value, etag, created: false };
}

type TemplateRow = {
  template_id: string;
  revision: string;
  working_definition: unknown;
  enabled: boolean;
  created_at: StoredTime;
  updated_at: StoredTime;
  selected_template_version: string | null;
  selected_definition: unknown;
  selected_created_at: StoredTime | null;
};
const TEMPLATE_SELECT = `SELECT template.*, version.definition AS selected_definition,
  version.created_at AS selected_created_at FROM outfit_templates AS template
  LEFT JOIN outfit_template_versions AS version
    ON version.template_version = template.selected_template_version`;

function templateValue(row: TemplateRow): OutfitTemplate {
  const value = {
    templateId: row.template_id,
    revision: Number(row.revision),
    workingDefinition: row.working_definition,
    enabled: row.enabled,
    selectedVersion:
      row.selected_template_version === null
        ? null
        : {
            templateVersion: row.selected_template_version,
            templateId: row.template_id,
            definition: row.selected_definition,
            createdAt: iso(row.selected_created_at!),
          },
    createdAt: iso(row.created_at),
    updatedAt: iso(row.updated_at),
  };
  if (!isOutfitSchema("OutfitTemplate", value))
    throw new Error("Stored outfit template violates its contract");
  return value;
}

type PlanRow = {
  plan_version: string;
  template_version: string;
  definition: unknown;
  signature: string;
  created_at: StoredTime;
};
function planValue(row: PlanRow): OutfitPlan {
  const value = {
    planVersion: row.plan_version,
    templateVersion: row.template_version,
    definition: row.definition,
    signature: row.signature,
    createdAt: iso(row.created_at),
  };
  if (!isOutfitSchema("OutfitPlan", value))
    throw new Error("Stored outfit plan violates its contract");
  return value;
}

type ImageRow = {
  asset_id: string;
  sha256: string;
  storage_key: string;
  asset_json: unknown;
  current_revision: string | null;
  definition: unknown;
  confirmed: boolean | null;
  reuse_enabled: boolean | null;
  profile_created_at: StoredTime | null;
  withdrawn: boolean;
  last_used_date: string | null;
  reserved_dates: string[];
};
const IMAGE_SELECT = `SELECT asset.asset_id, asset.sha256, asset.storage_key, asset.asset_json, current.current_revision,
  profile.definition, profile.confirmed, profile.reuse_enabled, profile.created_at AS profile_created_at,
  EXISTS(SELECT 1 FROM image_asset_withdrawal_events withdrawal
    JOIN daily_image_assets blocked ON blocked.asset_id = withdrawal.asset_id
    WHERE blocked.sha256 = asset.sha256) AS withdrawn,
  (SELECT max(observed.date)::text FROM (
    SELECT (event.snapshot->>'fortuneDate')::date AS date FROM outfit_library_events event
      WHERE event.resource_kind='use' AND event.snapshot->'servedAssetIds' @> jsonb_build_array(asset.asset_id)
    UNION ALL SELECT (event.snapshot->>'fortuneDate')::date FROM outfit_library_events event
      WHERE event.resource_kind='use' AND event.action='legacy_import' AND event.snapshot->>'assetId'=asset.asset_id
        AND jsonb_typeof(event.snapshot->'usedAt')='string'
  ) observed) AS last_used_date,
  ARRAY(SELECT DISTINCT usage.fortune_date::text FROM daily_outfit_uses usage
    WHERE usage.asset_id = asset.asset_id AND usage.status = 'reserved'
    ORDER BY usage.fortune_date::text) AS reserved_dates
  FROM daily_image_assets asset
  LEFT JOIN outfit_image_profile_currents current ON current.asset_id = asset.asset_id
  LEFT JOIN outfit_image_profile_versions profile
    ON profile.asset_id = current.asset_id AND profile.revision = current.current_revision`;

function imageValue(row: ImageRow): OutfitImageProfile {
  let profile: OutfitImageProfileVersion | null = null;
  if (row.current_revision !== null) {
    const candidate = {
      revision: Number(row.current_revision),
      definition: row.definition,
      confirmed: row.confirmed,
      reuseEnabled: row.reuse_enabled,
      createdAt: iso(row.profile_created_at!),
    };
    if (!isOutfitSchema("OutfitImageProfileVersion", candidate))
      throw new Error("Stored image classification violates its contract");
    profile = candidate;
  }
  const reasons = imageReuseReasons(row.asset_json, profile, row.withdrawn);
  return {
    assetId: row.asset_id,
    revision: Number(row.current_revision ?? 0),
    previewUrl: `/admin/api/v1/image-assets/${encodeURIComponent(row.asset_id)}/preview`,
    profile,
    reuseEligibility: { eligible: reasons.length === 0, reasons },
    lastUsedDate: row.last_used_date,
    reservedDates: row.reserved_dates.slice(0, 62),
  };
}

function queryFilters(filters: LibraryListFilters, definition: string) {
  const clauses: string[] = [];
  const values: unknown[] = [];
  const bind = (value: unknown) => {
    values.push(value);
    return `$${values.length}`;
  };
  if (filters.month !== undefined)
    clauses.push(
      `${definition} -> 'applicableMonths' @> ${bind(JSON.stringify([filters.month]))}::jsonb`,
    );
  if (filters.scenario !== undefined)
    clauses.push(`${definition} -> 'scenario' ->> 'code' = ${bind(filters.scenario)}`);
  if (filters.theme !== undefined)
    clauses.push(
      `${definition} -> 'themeCodes' @> ${bind(JSON.stringify([filters.theme]))}::jsonb`,
    );
  return { clauses, values, bind };
}

export class PostgresOutfitLibraryStore implements OutfitLibraryRepository {
  constructor(
    private readonly pool: Pool,
    private readonly cursors: OutfitLibraryCursor,
    private readonly generationAvailable: () => boolean = () => false,
  ) {}

  selectDayOutfit(
    correctionId: string,
    imageSlot: components["schemas"]["DailyImageSlot"],
    body: components["schemas"]["SelectDayOutfitRequest"],
    revision: DayOutfitSelectionRead["revision"],
    context: LibraryWriteContext,
  ): Promise<LibraryResult<components["schemas"]["DayOutfitSelectionResult"]>> {
    return this.mutate(
      "DayOutfitSelectionResult",
      "select_day_outfit",
      correctionId,
      context,
      { ...body, imageSlot, revision },
      async (client) => {
        // All outfit planners take this lock before reading occupancy. The
        // date-specific correction/draft locks still protect legacy editors.
        await client.query("SELECT pg_advisory_xact_lock(hashtextextended($1, 0))", [
          "five:outfit-selection",
        ]);
        const target = (
          await client.query<{
            draft_id: string;
            fortune_date: string;
            correction_revision: string;
            draft_revision: string;
            status: string;
            submitted_content_version: string | null;
            looks: unknown;
            modules: unknown;
          }>(
            `SELECT correction.draft_id,correction.fortune_date::text,correction.correction_revision,
          correction.status,draft.draft_revision,draft.submitted_content_version,draft.modules,
          draft.modules #> '{visual_and_rights,looks}' AS looks
          FROM day_corrections correction JOIN content_drafts draft ON draft.draft_id=correction.draft_id
          WHERE correction.correction_id=$1 FOR UPDATE OF correction,draft`,
            [correctionId],
          )
        ).rows[0];
        if (target === undefined) return { kind: "not_found" };
        if (target.status !== "open" || target.submitted_content_version !== null)
          return { kind: "invalid_state", message: "当前订正已开始应用，不能再修改搭配。" };
        const actualRevision = {
          correctionRevision: Number(target.correction_revision),
          draftRevision: Number(target.draft_revision),
        };
        if (
          revision.correctionRevision !== actualRevision.correctionRevision ||
          revision.draftRevision !== actualRevision.draftRevision
        )
          return { kind: "working_revision_mismatch", revision: actualRevision };
        if (!isOutfitSchema("DraftModules", target.modules))
          return { kind: "invalid_state", message: "当天草稿尚未准备完整，无法替换搭配。" };
        const channel = resolveOutfitSelectionChannel(target.modules, body.audience?.code);
        if (channel.kind !== "selected") return channel;
        const audience = channel.audience;
        const audienceCode = audience?.code ?? "legacy";
        target.looks = channel.looks;
        const found = await client.query(
          `SELECT template.template_id FROM outfit_plans plan
          JOIN outfit_template_versions version ON version.template_version=plan.template_version
          JOIN outfit_templates template ON template.template_id=version.template_id
          WHERE plan.plan_version=$1 FOR UPDATE OF template`,
          [body.planVersion],
        );
        if (found.rowCount === 0) return { kind: "not_found" };
        if (body.assetId !== null) {
          // Lock every known alias as well: a new name cannot race an existing
          // file's withdrawal. Foreign-key writes also wait for these row locks.
          await client.query(
            `SELECT asset_id FROM daily_image_assets WHERE sha256=(
            SELECT sha256 FROM daily_image_assets WHERE asset_id=$1)
            ORDER BY asset_id FOR UPDATE`,
            [body.assetId],
          );
        }
        const evidence = await this.selectionEvidence(client, target, imageSlot, audience);
        const candidate = evidence.candidates.find(
          (item) => item.plan.planVersion === body.planVersion && item.assetId === body.assetId,
        );
        const source = evidence.imageRows.find((row) => row.asset_id === body.assetId);
        const pendingInspection =
          body.savePendingInspection === true &&
          candidate !== undefined &&
          source !== undefined &&
          isAdminImageAsset(source.asset_json) &&
          outfitCandidateCanBeSavedPending(candidate, source.asset_json, body.allowRecentReuse);
        if (
          candidate === undefined ||
          (!outfitCandidateCanBeSelected(candidate, body.allowRecentReuse) && !pendingInspection)
        )
          return {
            kind: "ineligible",
            reasons: candidate?.reasons ?? ["garment_mismatch"],
            message: "这套方案或图片当前不符合选用条件。",
          };
        if (body.assetId === null) {
          const problem = inspectOutfitProjection(candidate.plan.definition);
          if (problem !== null) return { kind: "invalid_argument", message: problem };
          if (
            target.modules.calendar_algorithm === null ||
            target.modules.copy_and_formula === null
          )
            return { kind: "invalid_state", message: "请先准备当天日历和文字内容。" };
          const snapshot = outfitSlotSnapshot(
            target.modules,
            imageSlot,
            await readSlotSelection(client, target.draft_id, imageSlot, audience),
            audience,
          );
          await this.retireSelection(
            client,
            correctionId,
            imageSlot,
            evidence.current.filter(({ use }) => use.imageSlot === imageSlot).map(({ use }) => use),
            context,
            body.reason,
            audience,
          );
          const use: DailyOutfitUse = {
            useId: `outfit-use-${randomUUID()}`,
            revision: 1,
            fortuneDate: target.fortune_date,
            draftId: target.draft_id,
            imageSlot,
            ...(audience === undefined ? {} : { audience }),
            planVersion: body.planVersion,
            assetId: null,
            profileRevision: null,
            contentVersion: null,
            origin: "generated",
            status: "reserved",
            reason: body.reason,
            createdAt: context.occurredAt,
            updatedAt: context.occurredAt,
            usedAt: null,
          };
          await client.query(
            `INSERT INTO daily_outfit_uses(use_id,revision,fortune_date,draft_id,image_slot,plan_version,
            origin,status,reason,created_at,updated_at,audience_code) VALUES($1,1,$2,$3,$4,$5,'generated','reserved',$6,$7,$7,$8)`,
            [
              use.useId,
              use.fortuneDate,
              use.draftId,
              imageSlot,
              body.planVersion,
              body.reason,
              context.occurredAt,
              audienceCode,
            ],
          );
          const counter = (
            await client.query<{ generation_revision: string }>(
              "SELECT generation_revision FROM day_correction_image_slot_currents WHERE correction_id=$1 AND image_slot=$2 AND audience_code=$3 FOR UPDATE",
              [correctionId, imageSlot, audienceCode],
            )
          ).rows[0];
          const generationRevision = Number(counter?.generation_revision ?? 0) + 1;
          const jobId = `correction-image-job-${randomUUID()}`;
          await client.query(
            `INSERT INTO day_correction_image_jobs(job_id,correction_id,draft_id,fortune_date,image_slot,
            generation_revision,prompt_version,status,attempts,attempt_limit,available_at,actor_id,reason,request_id,requested_at,created_at,
            outfit_use_id,outfit_selection_snapshot,audience_code) VALUES($1,$2,$3,$4,$5,$6,$7,'queued',0,3,$8,$9,$10,$11,$8,$8,$12,$13::jsonb,$14)`,
            [
              jobId,
              correctionId,
              target.draft_id,
              target.fortune_date,
              imageSlot,
              generationRevision,
              OUTFIT_PLAN_PROMPT_VERSION,
              context.occurredAt,
              context.actorId,
              body.reason,
              context.requestId,
              use.useId,
              JSON.stringify(snapshot),
              audienceCode,
            ],
          );
          await client.query(
            `INSERT INTO day_correction_image_slot_currents(correction_id,draft_id,fortune_date,image_slot,current_job_id,generation_revision,updated_at,audience_code)
            VALUES($1,$2,$3,$4,$5,$6,$7,$8) ON CONFLICT(correction_id,image_slot,audience_code) DO UPDATE SET current_job_id=EXCLUDED.current_job_id,
              generation_revision=EXCLUDED.generation_revision,updated_at=EXCLUDED.updated_at`,
            [
              correctionId,
              target.draft_id,
              target.fortune_date,
              imageSlot,
              jobId,
              generationRevision,
              context.occurredAt,
              audienceCode,
            ],
          );
          await client.query(
            `INSERT INTO day_correction_image_request_events(request_event_id,job_id,correction_id,draft_id,
            fortune_date,image_slot,actor_id,reason,request_id,requested_at) VALUES($1,$1,$2,$3,$4,$5,$6,$7,$8,$9)`,
            [
              jobId,
              correctionId,
              target.draft_id,
              target.fortune_date,
              imageSlot,
              context.actorId,
              body.reason,
              context.requestId,
              context.occurredAt,
            ],
          );
          await client.query(
            "UPDATE content_drafts SET draft_revision=draft_revision+1,updated_at=$2 WHERE draft_id=$1",
            [target.draft_id, context.occurredAt],
          );
          await client.query(
            "UPDATE day_corrections SET correction_revision=correction_revision+1,updated_at=$2 WHERE correction_id=$1",
            [correctionId, context.occurredAt],
          );
          return {
            kind: "ok",
            accepted: true,
            etag: null,
            value: {
              correctionId,
              draftId: target.draft_id,
              correctionRevision: actualRevision.correctionRevision + 1,
              draftRevision: actualRevision.draftRevision + 1,
              use,
              generationJobId: jobId,
            },
            audit: {
              kind: "use",
              id: use.useId,
              revision: 1,
              action: "use_reserved",
              reason: body.reason,
              snapshot: { ...use, selectionReasons: candidate.reasons },
            },
          };
        }
        if (source === undefined || !isAdminImageAsset(source.asset_json))
          return {
            kind: "ineligible",
            reasons: ["asset_unavailable"],
            message: "图片尚不可交付，请先补全图片素材。",
          };
        const profileRevision = Number(source.current_revision);
        const ownGenerated =
          evidence.images
            .find((image) => image.image.assetId === body.assetId)
            ?.ownGenerationPlanVersions?.includes(body.planVersion) === true;
        const projectionProblem = inspectOutfitProjection(candidate.plan.definition);
        if (projectionProblem !== null)
          return { kind: "invalid_argument", message: projectionProblem };
        if (target.modules.calendar_algorithm === null || target.modules.copy_and_formula === null)
          return { kind: "invalid_state", message: "请先准备当天日历和文字内容。" };
        // Reuse creates a target-date binding; the source asset/date/metadata
        // remains untouched and can still be traced through its original record.
        await client.query(
          `INSERT INTO draft_image_candidates
          (draft_id,asset_id,fortune_date,image_slot,review_locked,uploaded_at,audience_code)
          VALUES ($1,$2,$3,$4,true,$5,$6) ON CONFLICT (draft_id,asset_id) DO NOTHING`,
          [
            target.draft_id,
            body.assetId,
            target.fortune_date,
            imageSlot,
            context.occurredAt,
            audienceCode,
          ],
        );
        const binding = (
          await client.query<{
            image_slot: string | null;
            review_locked: boolean;
            audience_code: string;
          }>(
            "SELECT image_slot,review_locked,audience_code FROM draft_image_candidates WHERE draft_id=$1 AND asset_id=$2",
            [target.draft_id, body.assetId],
          )
        ).rows[0];
        if (
          binding?.image_slot !== imageSlot ||
          binding.audience_code !== audienceCode ||
          (!binding.review_locked && !ownGenerated)
        )
          return {
            kind: "ineligible",
            reasons: ["same_day_duplicate"],
            message: "图片已有其他用途或仍可修改，请选择固定素材。",
          };
        await this.retireSelection(
          client,
          correctionId,
          imageSlot,
          evidence.current.filter(({ use }) => use.imageSlot === imageSlot).map(({ use }) => use),
          context,
          body.reason,
          audience,
        );
        const use: DailyOutfitUse = {
          useId: `outfit-use-${randomUUID()}`,
          revision: 1,
          fortuneDate: target.fortune_date,
          draftId: target.draft_id,
          imageSlot,
          ...(audience === undefined ? {} : { audience }),
          planVersion: body.planVersion,
          assetId: body.assetId,
          profileRevision: ownGenerated ? null : profileRevision,
          contentVersion: null,
          origin: ownGenerated ? "generated" : "library",
          status: pendingInspection ? "replacement_required" : "reserved",
          reason: body.reason,
          createdAt: context.occurredAt,
          updatedAt: context.occurredAt,
          usedAt: null,
        };
        await client.query(
          `INSERT INTO daily_outfit_uses (use_id,revision,fortune_date,draft_id,image_slot,
          plan_version,asset_id,profile_revision,origin,status,reason,created_at,updated_at,audience_code)
          VALUES ($1,1,$2,$3,$4,$5,$6,$7,$10,$11,$8,$9,$9,$12)`,
          [
            use.useId,
            use.fortuneDate,
            use.draftId,
            imageSlot,
            body.planVersion,
            body.assetId,
            use.profileRevision,
            body.reason,
            context.occurredAt,
            use.origin,
            use.status,
            audienceCode,
          ],
        );
        await selectOutfitAsset(client, {
          draftId: target.draft_id,
          ...(audience === undefined ? {} : { audience }),
          imageSlot,
          assetId: body.assetId,
          generated: ownGenerated,
          actorId: context.actorId,
          reason: body.reason,
          requestId: context.requestId,
          occurredAt: context.occurredAt,
        });
        const projected = await projectReadyOutfits(
          client,
          target.draft_id,
          target.fortune_date,
          target.modules,
          { includePendingSelections: pendingInspection },
        );
        await client.query(
          "UPDATE content_drafts SET modules=$2::jsonb,draft_revision=draft_revision+1,updated_at=$3 WHERE draft_id=$1",
          [target.draft_id, JSON.stringify(projected), context.occurredAt],
        );
        await client.query(
          "UPDATE day_corrections SET correction_revision=correction_revision+1,updated_at=$2 WHERE correction_id=$1",
          [correctionId, context.occurredAt],
        );
        const value: components["schemas"]["DayOutfitSelectionResult"] = {
          correctionId,
          draftId: target.draft_id,
          correctionRevision: actualRevision.correctionRevision + 1,
          draftRevision: actualRevision.draftRevision + 1,
          use,
          generationJobId: null,
        };
        return {
          kind: "ok",
          value,
          etag: null,
          audit: {
            kind: "use",
            id: use.useId,
            revision: use.revision,
            action: pendingInspection ? "use_replacement_required" : "use_reserved",
            reason: body.reason,
            snapshot: { ...use, selectionReasons: candidate.reasons },
          },
        };
      },
    );
  }

  private async retireSelection(
    client: PoolClient,
    correctionId: string,
    imageSlot: string,
    current: DailyOutfitUse[],
    context: LibraryWriteContext,
    reason: string,
    audience?: components["schemas"]["Audience"],
  ) {
    // Retain the generation counter for a later explicit retry. Removing
    // its current row would restart at revision 1 and collide with history.
    await client.query("SELECT pg_advisory_xact_lock(hashtextextended($1,0))", [
      `five:day-correction-image-current:${correctionId}:${imageSlot}${audience === undefined ? "" : `:${audience.code}`}`,
    ]);
    await client.query(
      `UPDATE day_correction_image_jobs job SET status='failed',
          claimed_at=NULL,lease_expires_at=NULL,worker_id=NULL,attempt_token=NULL,
          last_error='搭配已替换，该次生成已失效。'
          FROM day_correction_image_slot_currents current WHERE current.current_job_id=job.job_id
          AND current.correction_id=$1 AND current.image_slot=$2 AND current.audience_code=$3
          AND job.status IN ('queued','claimed','retryable')`,
      [correctionId, imageSlot, audience?.code ?? "legacy"],
    );
    for (const use of current) {
      const released: DailyOutfitUse = {
        ...use,
        revision: use.revision + 1,
        status: "released",
        updatedAt: context.occurredAt,
        reason,
      };
      await client.query(
        "UPDATE daily_outfit_uses SET revision=$2,status='released',updated_at=$3,reason=$4 WHERE use_id=$1",
        [use.useId, released.revision, context.occurredAt, reason],
      );
      await client.query(
        `INSERT INTO outfit_library_events (event_id,resource_kind,resource_id,resource_revision,
            action,snapshot,actor_id,reason,request_id,occurred_at)
            VALUES ($1,'use',$2,$3,'use_released',$4::jsonb,$5,$6,$7,$8)`,
        [
          `outfit-event-${randomUUID()}`,
          use.useId,
          released.revision,
          JSON.stringify(released),
          context.actorId,
          reason,
          context.requestId,
          context.occurredAt,
        ],
      );
    }
  }

  async getSelection(
    correctionId: string,
    imageSlot: components["schemas"]["DailyImageSlot"],
    filters: LibraryListFilters,
  ): Promise<LibraryResult<DayOutfitSelectionRead>> {
    const client = await this.pool.connect();
    try {
      // A page must not combine a pre-edit template with post-edit classification
      // or occupancy. The eventual write performs its own locked revalidation.
      await client.query("BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY");
      const target = (
        await client.query<{
          draft_id: string;
          fortune_date: string;
          correction_revision: string;
          draft_revision: string;
          status: string;
          submitted_content_version: string | null;
          looks: unknown;
          modules: unknown;
        }>(
          `SELECT correction.draft_id, correction.fortune_date::text,
          correction.correction_revision, draft.draft_revision, correction.status,
          draft.submitted_content_version, draft.modules, draft.modules #> '{visual_and_rights,looks}' AS looks
        FROM day_corrections correction JOIN content_drafts draft ON draft.draft_id=correction.draft_id
        WHERE correction.correction_id=$1`,
          [correctionId],
        )
      ).rows[0];
      if (target === undefined) {
        await client.query("COMMIT");
        return { kind: "not_found" };
      }
      const channel = resolveOutfitSelectionChannel(target.modules, filters.audience);
      if (channel.kind !== "selected") {
        await client.query("COMMIT");
        return channel;
      }
      const audience = channel.audience;
      target.looks = channel.looks;
      const { candidates, current } = await this.selectionEvidence(
        client,
        target,
        imageSlot,
        audience,
      );
      const snapshot = outfitCandidateSnapshot(candidates);
      const scope = `selection:${correctionId}:${audience?.code ?? "legacy"}:${imageSlot}:${target.correction_revision}:${target.draft_revision}:${snapshot}`;
      const after = this.cursors.decode(scope, filters);
      const offset = after === null ? 0 : Number(after.sort);
      if (
        !Number.isSafeInteger(offset) ||
        offset < 0 ||
        offset > candidates.length ||
        (after !== null && after.id !== snapshot)
      )
        throw new Error("invalid_cursor");
      const page = candidates.slice(offset, offset + filters.limit);
      const next = offset + page.length;
      const selection: components["schemas"]["DayOutfitSelection"] = {
        correctionId,
        draftId: target.draft_id,
        fortuneDate: target.fortune_date,
        imageSlot,
        ...(audience === undefined ? {} : { audience }),
        currentUse: current.find(({ use }) => use.imageSlot === imageSlot)?.use ?? null,
        candidates: page,
        nextCursor:
          next < candidates.length
            ? this.cursors.encode(scope, filters, { sort: String(next), id: snapshot })
            : null,
      };
      if (!isOutfitSchema("DayOutfitSelection", selection))
        throw new Error("Invalid outfit selection response");
      await client.query("COMMIT");
      return ready({
        selection,
        revision: {
          correctionRevision: Number(target.correction_revision),
          draftRevision: Number(target.draft_revision),
        },
      });
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally {
      client.release();
    }
  }

  private async selectionEvidence(
    client: PoolClient,
    target: {
      fortune_date: string;
      draft_id: string;
      status: string;
      submitted_content_version: string | null;
      looks: unknown;
      modules: unknown;
    },
    imageSlot: components["schemas"]["DailyImageSlot"],
    audience?: components["schemas"]["Audience"],
  ) {
    const plans = (
      await client.query<PlanRow & { enabled: boolean; selected_template_version: string | null }>(
        `SELECT plan.*, template.enabled, template.selected_template_version FROM outfit_plans plan
         JOIN outfit_template_versions version ON version.template_version=plan.template_version
         JOIN outfit_templates template ON template.template_id=version.template_id`,
      )
    ).rows
      .map((row) => ({
        plan: planValue(row),
        enabled: row.enabled,
        selectedTemplateVersion: row.selected_template_version,
      }))
      .filter(
        (entry) => audience === undefined || entry.plan.definition.audience.code === audience.code,
      );
    const imageRows = await withCurrentImageInspections(
      client,
      (await client.query<ImageRow>(IMAGE_SELECT)).rows,
    );
    const generated = (
      await client.query<{ asset_id: string; plan_version: string }>(
        `SELECT checkpoint.asset_id,usage.plan_version
      FROM outfit_generation_checkpoints checkpoint JOIN daily_outfit_uses usage ON usage.use_id=checkpoint.use_id
      WHERE usage.draft_id=$1 AND usage.fortune_date=$2 AND usage.image_slot=$3 AND usage.audience_code=$4 AND checkpoint.state='stored'`,
        [target.draft_id, target.fortune_date, imageSlot, audience?.code ?? "legacy"],
      )
    ).rows;
    const images: SelectableOutfitImage[] = imageRows.map((row) => ({
      image: imageValue(row),
      sha256: row.sha256,
      deliverable: row.storage_key.trim().length > 0 && !row.withdrawn,
      ownGenerationPlanVersions: isFreshOutfitGenerationUsable(row.asset_json, row.withdrawn)
        ? generated
            .filter((entry) => entry.asset_id === row.asset_id)
            .map((entry) => entry.plan_version)
        : [],
    }));
    const evidenceRows = (
      await client.query<{
        value: unknown;
        signature: string | null;
        family_id: string | null;
        image_group_id: string | null;
        sha256: string | null;
      }>(
        `SELECT ${OUTFIT_USE_JSON} AS value,
          plan.signature, plan.definition ->> 'familyId' AS family_id,
          profile.definition ->> 'imageGroupId' AS image_group_id, asset.sha256
        FROM daily_outfit_uses usage
        LEFT JOIN outfit_plans plan ON plan.plan_version=usage.plan_version
        LEFT JOIN daily_image_assets asset ON asset.asset_id=usage.asset_id
        LEFT JOIN outfit_image_profile_versions profile
          ON profile.asset_id=usage.asset_id AND profile.revision=usage.profile_revision
        WHERE usage.status='published' OR usage.used_at IS NOT NULL
          OR (usage.status IN ('reserved','replacement_required')
            AND usage.fortune_date BETWEEN $1::date - $3::integer AND $1::date + $3::integer)
          OR usage.draft_id=$2`,
        [target.fortune_date, target.draft_id, OUTFIT_ROTATION_POLICY.reservationWindowDays],
      )
    ).rows;
    const uses: OutfitUseEvidence[] = evidenceRows.map((row) => {
      if (!isOutfitSchema("DailyOutfitUse", row.value))
        throw new Error("Stored outfit use violates its contract");
      return {
        use: row.value,
        signature: row.signature,
        familyId: row.family_id,
        imageGroupId: row.image_group_id,
        sha256: row.sha256,
      };
    });
    const receipts = await readOutfitPublicationReceipts(
      client,
      uses.map(({ use }) => use.useId),
    );
    for (const entry of uses) {
      const receipt = receipts.get(entry.use.useId);
      if (receipt !== undefined) {
        entry.publishedImages = receipt.images;
        entry.use = { ...entry.use, publishedAssetIds: receipt.assetIds };
      }
    }
    const allCurrent = uses.filter(
      ({ use }) => use.draftId === target.draft_id && use.status !== "released",
    );
    const current = allCurrent.filter(
      ({ use }) => (use.audience?.code ?? "legacy") === (audience?.code ?? "legacy"),
    );
    const siblings: OutfitSibling[] = allCurrent
      .filter(({ use }) => use.status !== "replacement_required")
      .map((evidence) => ({
        audienceCode: evidence.use.audience?.code,
        imageSlot: evidence.use.imageSlot,
        assetId: evidence.use.assetId,
        signature: evidence.signature,
        imageGroupId: evidence.imageGroupId,
        sha256: evidence.sha256,
      }));
    let audienceCode: string = audience?.code ?? INITIAL_OUTFIT_AUDIENCE.code;
    // Old content may have covers but no recorded plan. At least preserve
    // file/group identity so it cannot be selected for both required slots.
    const modules = isOutfitSchema("DraftModules", target.modules) ? target.modules : null;
    const siblingLooks =
      modules?.audience_channels === undefined
        ? Array.isArray(target.looks)
          ? target.looks.map((look: unknown) => ({ look, channelCode: undefined }))
          : []
        : modules.audience_channels.flatMap((channel) =>
            channel.visual_and_rights.looks.map((look) => ({
              look,
              channelCode: channel.audience.code,
            })),
          );
    for (const { look: raw, channelCode } of siblingLooks) {
      if (raw === null || typeof raw !== "object") continue;
      const look = raw as Record<string, unknown>;
      if (
        audience === undefined &&
        isOutfitSchema("Audience", look.audience) &&
        look.imageSlot === imageSlot
      )
        audienceCode =
          look.audience.code === "all" ? INITIAL_OUTFIT_AUDIENCE.code : look.audience.code;
      if (
        !isOutfitSchema("DailyImageSlot", look.imageSlot) ||
        typeof look.coverAssetId !== "string"
      )
        continue;
      if (
        siblings.some(
          (sibling) =>
            sibling.imageSlot === look.imageSlot &&
            sibling.audienceCode === channelCode &&
            sibling.assetId === look.coverAssetId,
        )
      )
        continue;
      const source = images.find((image) => image.image.assetId === look.coverAssetId);
      siblings.push({
        audienceCode: channelCode,
        imageSlot: look.imageSlot,
        assetId: look.coverAssetId,
        signature: null,
        sha256: source?.sha256 ?? null,
        imageGroupId: source?.image.profile?.definition.imageGroupId ?? null,
      });
    }
    const colorBasis = resolveDayColorBasis(
      target.fortune_date,
      isOutfitSchema("DraftModules", target.modules)
        ? target.modules.calendar_algorithm?.colorBasis
        : undefined,
    );
    const candidates =
      target.status === "open" && target.submitted_content_version === null && colorBasis !== null
        ? rankOutfitCandidates({
            fortuneDate: target.fortune_date,
            colorBasisElement: colorBasis.element,
            draftId: target.draft_id,
            imageSlot,
            audienceCode,
            channelCode: audience?.code,
            plans,
            images,
            uses,
            siblings,
            // Plan-bound generation is enabled only when the Worker can consume
            // that immutable plan; a configured legacy generator is insufficient.
            generation: this.generationAvailable() ? "available" : "unconfigured",
          })
        : [];
    return {
      candidates: candidates.map((candidate) => {
        const source = imageRows.find((row) => row.asset_id === candidate.assetId);
        return {
          ...candidate,
          canSavePendingInspection:
            source !== undefined &&
            isAdminImageAsset(source.asset_json) &&
            outfitCandidateCanBeSavedPending(candidate, source.asset_json, true),
        };
      }),
      current,
      plans,
      images,
      imageRows,
    };
  }

  private async mutate<Name extends WritableSchema>(
    schema: Name,
    operation: string,
    resourceId: string,
    context: LibraryWriteContext,
    body: unknown,
    work: (client: PoolClient) => Promise<WriteReady<components["schemas"][Name]> | LibraryFailure>,
  ): Promise<LibraryResult<components["schemas"][Name]>> {
    const client = await this.pool.connect();
    const hash = outfitHash({ operation, resourceId, body, ifMatch: context.ifMatch ?? null });
    const created = operation === "create_template" || operation === "create_plan";
    try {
      await client.query("BEGIN");
      await client.query("SELECT pg_advisory_xact_lock(hashtextextended($1, 0))", [
        `five:outfit-idempotency:${context.actorId}:${operation}:${resourceId}:${context.idempotencyKey}`,
      ]);
      const prior = await client.query<{
        request_hash: string;
        response_json: unknown;
        response_etag: string | null;
        response_status: number;
      }>(
        `SELECT request_hash, response_json, response_etag, response_status FROM outfit_library_idempotency
         WHERE actor_id=$1 AND operation=$2 AND resource_id=$3 AND idempotency_key=$4`,
        [context.actorId, operation, resourceId, context.idempotencyKey],
      );
      const saved = prior.rows[0];
      if (saved !== undefined) {
        await client.query("COMMIT");
        if (saved.request_hash !== hash) return { kind: "idempotency_conflict" };
        if (!isOutfitSchema(schema, saved.response_json))
          throw new Error("Stored library operation result violates its contract");
        return {
          kind: "ok",
          value: saved.response_json,
          etag: saved.response_etag,
          created: saved.response_status === 201,
          ...(saved.response_status === 202 ? { accepted: true } : {}),
        };
      }
      const result = await work(client);
      if (result.kind !== "ok") {
        await client.query("ROLLBACK");
        return result;
      }
      if (!isOutfitSchema(schema, result.value))
        throw new Error("Library operation produced an invalid result");
      const audit = result.audit;
      await client.query(
        `INSERT INTO outfit_library_events (event_id, resource_kind, resource_id, resource_revision,
          action, snapshot, actor_id, reason, request_id, occurred_at)
         VALUES ($1,$2,$3,$4,$5,$6::jsonb,$7,$8,$9,$10)`,
        [
          `outfit-event-${randomUUID()}`,
          audit.kind,
          audit.id,
          audit.revision,
          audit.action,
          JSON.stringify(audit.snapshot ?? result.value),
          context.actorId,
          audit.reason.trim(),
          context.requestId,
          context.occurredAt,
        ],
      );
      await client.query(
        `INSERT INTO outfit_library_idempotency (actor_id, operation, resource_id, idempotency_key,
          request_hash, response_status, response_json, response_etag, created_at)
         VALUES ($1,$2,$3,$4,$5,$6,$7::jsonb,$8,$9)`,
        [
          context.actorId,
          operation,
          resourceId,
          context.idempotencyKey,
          hash,
          result.accepted ? 202 : created ? 201 : 200,
          JSON.stringify(result.value),
          result.etag,
          context.occurredAt,
        ],
      );
      await client.query("COMMIT");
      return {
        kind: "ok",
        value: result.value,
        etag: result.etag,
        created,
        ...(result.accepted ? { accepted: true } : {}),
      };
    } catch (error) {
      await client.query("ROLLBACK").catch(() => undefined);
      throw error;
    } finally {
      client.release();
    }
  }

  private async template(
    id: string,
    reader: Reader = this.pool,
    lock = false,
  ): Promise<OutfitTemplate | null> {
    const result = await reader.query<TemplateRow>(
      `${TEMPLATE_SELECT} WHERE template.template_id=$1 ${lock ? "FOR UPDATE OF template" : ""}`,
      [id],
    );
    return result.rows[0] === undefined ? null : templateValue(result.rows[0]);
  }

  async getTemplate(id: string): Promise<LibraryResult<OutfitTemplate>> {
    const value = await this.template(id);
    return value === null
      ? { kind: "not_found" }
      : ready(value, outfitEtag("template", id, value.revision));
  }

  async getTemplateVersion(id: string): Promise<OutfitTemplateVersion | null> {
    const result = await this.pool.query<{
      template_version: string;
      template_id: string;
      definition: unknown;
      created_at: StoredTime;
    }>("SELECT * FROM outfit_template_versions WHERE template_version=$1", [id]);
    const row = result.rows[0];
    if (row === undefined) return null;
    const value = {
      templateVersion: row.template_version,
      templateId: row.template_id,
      definition: row.definition,
      createdAt: iso(row.created_at),
    };
    if (!isOutfitSchema("OutfitTemplateVersion", value))
      throw new Error("Stored template version violates its contract");
    return value;
  }

  private page<T>(
    kind: string,
    filters: LibraryListFilters,
    rows: T[],
    position: (row: T) => OutfitCursorPosition,
  ): LibraryPage<T> {
    const items = rows.slice(0, filters.limit);
    const last = items.at(-1);
    return {
      items,
      nextCursor:
        rows.length > filters.limit && last !== undefined
          ? this.cursors.encode(kind, filters, position(last))
          : null,
    };
  }

  async listTemplates(
    filters: LibraryListFilters,
  ): Promise<LibraryResult<LibraryPage<OutfitTemplate>>> {
    const after = this.cursors.decode("templates", filters);
    const { clauses, values, bind } = queryFilters(filters, "template.working_definition");
    if (filters.enabled !== undefined) clauses.push(`template.enabled=${bind(filters.enabled)}`);
    if (after)
      clauses.push(
        `(template.updated_at < ${bind(after.sort)}::timestamptz OR (template.updated_at = $${values.length}::timestamptz AND template.template_id > ${bind(after.id)}))`,
      );
    const rows = await this.pool.query<TemplateRow>(
      `${TEMPLATE_SELECT} ${clauses.length ? `WHERE ${clauses.join(" AND ")}` : ""}
      ORDER BY template.updated_at DESC, template.template_id ASC LIMIT ${bind(filters.limit + 1)}`,
      values,
    );
    return ready(
      this.page("templates", filters, rows.rows.map(templateValue), (value) => ({
        sort: value.updatedAt,
        id: value.templateId,
      })),
    );
  }

  createTemplate(
    body: components["schemas"]["CreateOutfitTemplateRequest"],
    context: LibraryWriteContext,
  ): Promise<LibraryResult<OutfitTemplate>> {
    return this.mutate(
      "OutfitTemplate",
      "create_template",
      "outfit-templates",
      context,
      body,
      async (client) => {
        const id = `outfit-template-${randomUUID()}`;
        await client.query(
          `INSERT INTO outfit_templates (template_id, revision, working_definition, enabled, created_at, updated_at)
        VALUES ($1,1,$2::jsonb,false,$3,$3)`,
          [id, JSON.stringify(body.definition), context.occurredAt],
        );
        const value = (await this.template(id, client))!;
        return {
          kind: "ok",
          value,
          etag: outfitEtag("template", id, value.revision),
          audit: {
            kind: "template",
            id,
            revision: value.revision,
            action: "template_created",
            reason: body.reason,
          },
        };
      },
    );
  }

  updateTemplate(
    id: string,
    operation: "save_template" | "freeze_template" | "set_template_availability",
    body:
      | components["schemas"]["SaveOutfitTemplateRequest"]
      | components["schemas"]["FreezeOutfitTemplateRequest"],
    context: LibraryWriteContext,
  ): Promise<LibraryResult<OutfitTemplate>> {
    return this.mutate("OutfitTemplate", operation, id, context, body, async (client) => {
      const old = await this.template(id, client, true);
      if (old === null) return { kind: "not_found" };
      const etag = outfitEtag("template", id, old.revision);
      if (context.ifMatch !== etag) return { kind: "revision_mismatch", etag };
      const revision = old.revision + 1;
      if (operation === "save_template" && "definition" in body) {
        await client.query(
          `UPDATE outfit_templates SET working_definition=$2::jsonb, revision=$3, updated_at=$4 WHERE template_id=$1`,
          [id, JSON.stringify(body.definition), revision, context.occurredAt],
        );
      } else if (operation === "freeze_template" && "enabled" in body) {
        const version = `outfit-template-version-${randomUUID()}`;
        await client.query(
          `INSERT INTO outfit_template_versions (template_version, template_id, family_id, definition, created_at)
          VALUES ($1,$2,$3,$4::jsonb,$5)`,
          [
            version,
            id,
            old.workingDefinition.familyId,
            JSON.stringify(old.workingDefinition),
            context.occurredAt,
          ],
        );
        await client.query(
          `UPDATE outfit_templates SET selected_template_version=$2, enabled=$3, revision=$4, updated_at=$5 WHERE template_id=$1`,
          [id, version, body.enabled, revision, context.occurredAt],
        );
      } else if (operation === "set_template_availability" && "enabled" in body) {
        if (body.enabled && old.selectedVersion === null)
          return {
            kind: "ineligible",
            reasons: ["template_disabled"],
            message: "请先保存一个模板版本，再启用。",
          };
        await client.query(
          `UPDATE outfit_templates SET enabled=$2, revision=$3, updated_at=$4 WHERE template_id=$1`,
          [id, body.enabled, revision, context.occurredAt],
        );
      } else return { kind: "invalid_argument", message: "模板操作参数无效。" };
      const value = (await this.template(id, client))!;
      const actions = {
        save_template: "template_saved",
        freeze_template: "template_frozen",
        set_template_availability: "template_availability_changed",
      };
      return {
        kind: "ok",
        value,
        etag: outfitEtag("template", id, value.revision),
        audit: {
          kind: "template",
          id,
          revision: value.revision,
          action: actions[operation],
          reason: body.reason,
        },
      };
    });
  }

  async getPlan(id: string): Promise<LibraryResult<OutfitPlan>> {
    const result = await this.pool.query<PlanRow>(
      "SELECT * FROM outfit_plans WHERE plan_version=$1",
      [id],
    );
    return result.rows[0] === undefined ? { kind: "not_found" } : ready(planValue(result.rows[0]));
  }

  async listPlans(filters: LibraryListFilters): Promise<LibraryResult<LibraryPage<OutfitPlan>>> {
    const after = this.cursors.decode("plans", filters);
    const { clauses, values, bind } = queryFilters(filters, "plan.definition");
    if (filters.templateVersion !== undefined)
      clauses.push(`plan.template_version=${bind(filters.templateVersion)}`);
    if (after)
      clauses.push(
        `(plan.created_at < ${bind(after.sort)}::timestamptz OR (plan.created_at = $${values.length}::timestamptz AND plan.plan_version > ${bind(after.id)}))`,
      );
    const result = await this.pool.query<PlanRow>(
      `SELECT plan.* FROM outfit_plans plan ${clauses.length ? `WHERE ${clauses.join(" AND ")}` : ""}
      ORDER BY plan.created_at DESC, plan.plan_version ASC LIMIT ${bind(filters.limit + 1)}`,
      values,
    );
    return ready(
      this.page("plans", filters, result.rows.map(planValue), (value) => ({
        sort: value.createdAt,
        id: value.planVersion,
      })),
    );
  }

  createPlan(
    body: components["schemas"]["CreateOutfitPlanRequest"],
    context: LibraryWriteContext,
  ): Promise<LibraryResult<OutfitPlan>> {
    return this.mutate(
      "OutfitPlan",
      "create_plan",
      "outfit-plans",
      context,
      body,
      async (client) => {
        const version = `outfit-plan-${randomUUID()}`;
        const result = await client.query<PlanRow>(
          `INSERT INTO outfit_plans (plan_version, template_version, signature, definition, created_at)
        VALUES ($1,$2,$3,$4::jsonb,$5) RETURNING *`,
          [
            version,
            body.templateVersion,
            outfitPlanSignature(body.definition),
            JSON.stringify(body.definition),
            context.occurredAt,
          ],
        );
        return {
          kind: "ok",
          value: planValue(result.rows[0]!),
          etag: null,
          audit: {
            kind: "plan",
            id: version,
            revision: 1,
            action: "plan_created",
            reason: body.reason,
          },
        };
      },
    );
  }

  private async image(id: string, reader: Reader = this.pool): Promise<OutfitImageProfile | null> {
    const result = await reader.query<ImageRow>(`${IMAGE_SELECT} WHERE asset.asset_id=$1`, [id]);
    const current = await withCurrentImageInspections(reader, result.rows);
    return current[0] === undefined ? null : imageValue(current[0]);
  }

  async getImage(id: string): Promise<LibraryResult<OutfitImageProfile>> {
    const value = await this.image(id);
    return value === null
      ? { kind: "not_found" }
      : ready(value, outfitEtag("image", id, value.revision));
  }

  async listImages(
    filters: LibraryListFilters,
  ): Promise<LibraryResult<LibraryPage<OutfitImageProfile>>> {
    let after = this.cursors.decode("images", filters)?.id;
    const found: OutfitImageProfile[] = [];
    while (found.length <= filters.limit) {
      const { clauses, values, bind } = queryFilters(filters, "profile.definition");
      if (after) clauses.push(`asset.asset_id > ${bind(after)}`);
      if (filters.planVersion)
        clauses.push(
          `profile.definition -> 'planVersions' @> ${bind(JSON.stringify([filters.planVersion]))}::jsonb`,
        );
      if (filters.colorCode)
        clauses.push(
          `profile.definition @> ${bind(JSON.stringify({ parts: [{ colors: [{ colorCode: filters.colorCode }] }] }))}::jsonb`,
        );
      if (filters.category)
        clauses.push(
          `profile.definition @> ${bind(JSON.stringify({ parts: [{ category: filters.category }] }))}::jsonb`,
        );
      const result = await this.pool.query<ImageRow>(
        `${IMAGE_SELECT} ${clauses.length ? `WHERE ${clauses.join(" AND ")}` : ""}
        ORDER BY asset.asset_id ASC LIMIT 50`,
        values,
      );
      for (const row of await withCurrentImageInspections(this.pool, result.rows)) {
        const image = imageValue(row);
        if (
          (filters.eligible === undefined ||
            image.reuseEligibility.eligible === filters.eligible) &&
          imageMatchesElementFilters(image.profile, filters.dayElement, filters.imageSlot)
        )
          found.push(image);
        if (found.length > filters.limit) break;
      }
      if (found.length > filters.limit || result.rows.length < 50) break;
      after = result.rows.at(-1)?.asset_id;
    }
    return ready(this.page("images", filters, found, (value) => ({ sort: "", id: value.assetId })));
  }

  saveImage(
    id: string,
    body: components["schemas"]["SaveOutfitImageProfileRequest"],
    context: LibraryWriteContext,
  ): Promise<LibraryResult<OutfitImageProfile>> {
    return this.mutate(
      "OutfitImageProfile",
      "save_image_profile",
      id,
      context,
      body,
      async (client) => {
        const asset = await client.query(
          "SELECT asset_id FROM daily_image_assets WHERE asset_id=$1 FOR UPDATE",
          [id],
        );
        if (asset.rowCount === 0) return { kind: "not_found" };
        await client.query(
          "INSERT INTO outfit_image_profile_currents (asset_id) VALUES ($1) ON CONFLICT DO NOTHING",
          [id],
        );
        const old = (await this.image(id, client))!;
        const etag = outfitEtag("image", id, old.revision);
        if (etag !== context.ifMatch) return { kind: "revision_mismatch", etag };
        const revision = old.revision + 1;
        await client.query(
          `INSERT INTO outfit_image_profile_versions (asset_id, revision, definition, confirmed, reuse_enabled, created_at)
        VALUES ($1,$2,$3::jsonb,$4,$5,$6)`,
          [
            id,
            revision,
            JSON.stringify(body.definition),
            body.confirmed,
            body.reuseEnabled,
            context.occurredAt,
          ],
        );
        await client.query(
          "UPDATE outfit_image_profile_currents SET current_revision=$2 WHERE asset_id=$1",
          [id, revision],
        );
        const value = (await this.image(id, client))!;
        return {
          kind: "ok",
          value,
          etag: outfitEtag("image", id, revision),
          audit: {
            kind: "image",
            id,
            revision,
            action: "image_profile_saved",
            reason: body.reason,
          },
        };
      },
    );
  }

  async listUses(filters: LibraryListFilters): Promise<LibraryResult<LibraryPage<DailyOutfitUse>>> {
    const after = this.cursors.decode("uses", filters);
    const clauses: string[] = [];
    const values: unknown[] = [];
    const bind = (value: unknown) => {
      values.push(value);
      return `$${values.length}`;
    };
    if (filters.fortuneDate) clauses.push(`fortune_date=${bind(filters.fortuneDate)}::date`);
    if (filters.assetId) {
      const value = bind(filters.assetId);
      clauses.push(`(asset_id=${value} OR EXISTS(SELECT 1 FROM outfit_library_events event
        WHERE event.resource_kind='use' AND event.resource_id=usage.use_id AND event.snapshot->'servedAssetIds' @> jsonb_build_array(${value}::text)))`);
    }
    if (filters.planVersion) clauses.push(`plan_version=${bind(filters.planVersion)}`);
    if (filters.status) clauses.push(`status=${bind(filters.status)}`);
    if (after)
      clauses.push(
        `(fortune_date < ${bind(after.sort)}::date OR (fortune_date = $${values.length}::date AND use_id > ${bind(after.id)}))`,
      );
    const result = await this.pool.query<{ value: unknown }>(
      `SELECT ${OUTFIT_USE_JSON} AS value FROM daily_outfit_uses usage
      ${clauses.length ? `WHERE ${clauses.join(" AND ")}` : ""}
      ORDER BY fortune_date DESC, use_id ASC LIMIT ${bind(filters.limit + 1)}`,
      values,
    );
    const rows = result.rows.map((row) => {
      if (!isOutfitSchema("DailyOutfitUse", row.value))
        throw new Error("Stored outfit use violates its contract");
      return row.value;
    });
    return ready(
      this.page("uses", filters, await withPublishedAssets(this.pool, rows), (value) => ({
        sort: value.fortuneDate,
        id: value.useId,
      })),
    );
  }
}
