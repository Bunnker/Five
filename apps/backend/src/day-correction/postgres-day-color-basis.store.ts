import { randomUUID } from "node:crypto";
import { canEditDayCorrection } from "./day-correction.store";
import type { components } from "@five/api-contract";
import { isOutfitSchema as isAdminContentSchema } from "@five/api-contract/outfit-library";
import type { Pool, PoolClient } from "pg";
import { resolveDayColorBasis, type DayColorBasisDecision } from "../calendar/day-color-basis";
import { outfitHash } from "../outfit-library/outfit-library.rules";
import { projectReadyOutfits } from "../outfit-library/postgres-outfit-generation-completion";
import { prepareDayColorBasisChange, type ColorBasisSelection } from "./day-color-basis-change";
import type { DayCorrectionWorkingRevision } from "./day-correction.workflow";

type ChangeResult = components["schemas"]["DayColorBasisChangeResult"];
export type ChangeDayColorBasisResult =
  | { kind: "updated" | "existing"; result: ChangeResult }
  | { kind: "invalid_argument" | "invalid_state" | "not_found" | "idempotency_conflict" }
  | { kind: "revision_mismatch"; revision: DayCorrectionWorkingRevision };
type ChangeInput = {
  correctionId: string;
  expectedRevision: DayCorrectionWorkingRevision;
  command: unknown;
  actorId: string;
  requestId: string;
  occurredAt: string;
  idempotencyKey: string;
};

export class PostgresDayColorBasisStore {
  constructor(private readonly pool: Pool) {}

  async change(input: ChangeInput): Promise<ChangeDayColorBasisResult> {
    if (!isAdminContentSchema("SetDayColorBasisRequest", input.command))
      return { kind: "invalid_argument" };
    const command = input.command;
    const hash = outfitHash({ command, expectedRevision: input.expectedRevision });
    const client = await this.pool.connect();
    try {
      await client.query("BEGIN");
      await client.query("SELECT pg_advisory_xact_lock(hashtextextended($1,0))", [
        `five:color-basis:${input.actorId}:${input.correctionId}:${input.idempotencyKey}`,
      ]);
      const previous = (
        await client.query<{ request_hash: string; result: unknown }>(
          "SELECT request_hash,result FROM day_color_basis_decisions WHERE actor_id=$1 AND correction_id=$2 AND idempotency_key=$3",
          [input.actorId, input.correctionId, input.idempotencyKey],
        )
      ).rows[0];
      if (previous !== undefined) {
        await client.query("COMMIT");
        if (previous.request_hash !== hash) return { kind: "idempotency_conflict" };
        if (!isAdminContentSchema("DayColorBasisChangeResult", previous.result))
          throw new Error("Invalid stored color basis result");
        return { kind: "existing", result: previous.result };
      }
      const result = await this.apply(client, input, command, hash);
      await client.query(result.kind === "updated" ? "COMMIT" : "ROLLBACK");
      return result;
    } catch (error) {
      await client.query("ROLLBACK").catch(() => undefined);
      throw error;
    } finally {
      client.release();
    }
  }

  private async apply(
    client: PoolClient,
    input: ChangeInput,
    command: components["schemas"]["SetDayColorBasisRequest"],
    hash: string,
  ): Promise<ChangeDayColorBasisResult> {
    // Use the same ordering as outfit selection/completion: global occupancy,
    // correction and draft, then slot-generation locks. No jobs are dispatched.
    await client.query("SELECT pg_advisory_xact_lock(hashtextextended($1,0))", [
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
        modules: unknown;
      }>(
        `SELECT correction.draft_id,correction.fortune_date::text,correction.correction_revision,
      correction.status,draft.draft_revision,draft.submitted_content_version,draft.modules
      FROM day_corrections correction JOIN content_drafts draft ON draft.draft_id=correction.draft_id
      WHERE correction.correction_id=$1 FOR UPDATE OF correction,draft`,
        [input.correctionId],
      )
    ).rows[0];
    if (target === undefined) return { kind: "not_found" };
    if (!canEditDayCorrection(target.status, target.submitted_content_version))
      return { kind: "invalid_state" };
    const revision = {
      correctionRevision: Number(target.correction_revision),
      draftRevision: Number(target.draft_revision),
    };
    if (
      revision.correctionRevision !== input.expectedRevision.correctionRevision ||
      revision.draftRevision !== input.expectedRevision.draftRevision
    )
      return { kind: "revision_mismatch", revision };
    if (!isAdminContentSchema("DraftModules", target.modules)) return { kind: "invalid_state" };
    const original = resolveDayColorBasis(target.fortune_date);
    if (original === null) return { kind: "invalid_state" };
    const decision: DayColorBasisDecision = {
      decisionId: `color-basis-${randomUUID()}`,
      fortuneDate: target.fortune_date,
      originalElement: original.originalElement,
      element: command.mode === "automatic" ? original.originalElement : command.element,
      mode: command.mode,
      actorId: input.actorId,
      reason: command.reason.trim(),
      changedAt: input.occurredAt,
    };
    if (!isAdminContentSchema("DayColorBasisDecision", decision))
      return { kind: "invalid_argument" };
    const rows = (
      await client.query<{
        image_slot: components["schemas"]["DailyImageSlot"];
        definition: unknown;
        profile: unknown;
      }>(
        `
      WITH slots AS (
        SELECT image_slot FROM draft_image_slot_selections WHERE draft_id=$1
        UNION SELECT image_slot FROM daily_outfit_uses WHERE draft_id=$1 AND status='reserved'
        UNION SELECT image_slot FROM day_correction_image_jobs WHERE correction_id=$2 AND status IN ('queued','claimed','retryable')
      ) SELECT slots.image_slot,plan.definition,
        CASE WHEN profile.revision IS NULL THEN NULL ELSE jsonb_build_object('revision',profile.revision,
          'definition',profile.definition,'confirmed',profile.confirmed,'reuseEnabled',profile.reuse_enabled,'createdAt',profile.created_at) END AS profile
      FROM slots LEFT JOIN daily_outfit_uses usage ON usage.draft_id=$1 AND usage.image_slot=slots.image_slot AND usage.status='reserved'
      LEFT JOIN outfit_plans plan ON plan.plan_version=usage.plan_version
      LEFT JOIN outfit_image_profile_versions profile ON profile.asset_id=usage.asset_id AND profile.revision=usage.profile_revision
    `,
        [target.draft_id, input.correctionId],
      )
    ).rows;
    const selections: ColorBasisSelection[] = rows.map((row) => ({
      imageSlot: row.image_slot,
      plan: isAdminContentSchema("OutfitPlanDefinition", row.definition) ? row.definition : null,
      profile: isAdminContentSchema("OutfitImageProfileVersion", row.profile) ? row.profile : null,
    }));
    const prepared = prepareDayColorBasisChange({
      fortuneDate: target.fortune_date,
      modules: target.modules,
      decision,
      selections,
    });
    if (prepared.kind !== "ready") return prepared;
    for (const slot of [...prepared.invalidatedImageSlots].sort()) {
      await client.query("SELECT pg_advisory_xact_lock(hashtextextended($1,0))", [
        `five:day-correction-image-current:${input.correctionId}:${slot}`,
      ]);
      await client.query(
        `UPDATE day_correction_image_jobs SET status='failed',claimed_at=NULL,lease_expires_at=NULL,
        worker_id=NULL,attempt_token=NULL,last_error='本日配色依据已调整，原方案需要替换。'
        WHERE correction_id=$1 AND image_slot=$2 AND status IN ('queued','claimed','retryable')`,
        [input.correctionId, slot],
      );
      await client.query(
        "DELETE FROM draft_image_slot_selections WHERE draft_id=$1 AND image_slot=$2",
        [target.draft_id, slot],
      );
      await client.query(
        `WITH changed AS (
        UPDATE daily_outfit_uses SET status='replacement_required',revision=revision+1,reason=$3,updated_at=$4
        WHERE draft_id=$1 AND image_slot=$2 AND status='reserved' RETURNING *
      ) INSERT INTO outfit_library_events(event_id,resource_kind,resource_id,resource_revision,action,snapshot,actor_id,reason,request_id,occurred_at)
      SELECT $5,'use',use_id,revision,'use_replacement_required',jsonb_build_object(
        'useId',use_id,'revision',revision,'fortuneDate',fortune_date,'draftId',draft_id,'imageSlot',image_slot,
        'planVersion',plan_version,'assetId',asset_id,'profileRevision',profile_revision,'contentVersion',content_version,
        'origin',origin,'status',status,'reason',reason,'createdAt',created_at,'updatedAt',updated_at,'usedAt',used_at),
        $6,$3,$7,$4 FROM changed`,
        [
          target.draft_id,
          slot,
          command.reason.trim(),
          input.occurredAt,
          `basis-event-${randomUUID()}`,
          input.actorId,
          input.requestId,
        ],
      );
    }
    const modules =
      prepared.modules.visual_and_rights === null
        ? await projectReadyOutfits(client, target.draft_id, target.fortune_date, prepared.modules)
        : prepared.modules;
    const result: ChangeResult = {
      correctionId: input.correctionId,
      draftId: target.draft_id,
      fortuneDate: target.fortune_date,
      correctionRevision: revision.correctionRevision + 1,
      draftRevision: revision.draftRevision + 1,
      decision,
      invalidatedImageSlots: prepared.invalidatedImageSlots,
    };
    if (
      !isAdminContentSchema("DraftModules", modules) ||
      !isAdminContentSchema("DayColorBasisChangeResult", result)
    )
      throw new Error("Color basis change produced an invalid draft or result");
    await client.query(
      "UPDATE content_drafts SET modules=$2::jsonb,draft_revision=$3,updated_at=$4 WHERE draft_id=$1",
      [target.draft_id, JSON.stringify(modules), result.draftRevision, input.occurredAt],
    );
    await client.query(
      "UPDATE day_corrections SET correction_revision=$2,updated_at=$3 WHERE correction_id=$1",
      [input.correctionId, result.correctionRevision, input.occurredAt],
    );
    await client.query(
      `INSERT INTO day_color_basis_decisions(decision_id,correction_id,draft_id,fortune_date,previous_decision_id,
      previous_draft_revision,draft_revision,correction_revision,actor_id,idempotency_key,request_hash,decision,result,created_at,request_id)
      VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12::jsonb,$13::jsonb,$14,$15)`,
      [
        decision.decisionId,
        input.correctionId,
        target.draft_id,
        target.fortune_date,
        target.modules.calendar_algorithm?.colorBasis?.decisionId ?? null,
        revision.draftRevision,
        result.draftRevision,
        result.correctionRevision,
        input.actorId,
        input.idempotencyKey,
        hash,
        JSON.stringify(decision),
        JSON.stringify(result),
        input.occurredAt,
        input.requestId,
      ],
    );
    return { kind: "updated", result };
  }
}
