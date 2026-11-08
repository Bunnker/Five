import { hasDailyImageCoverage } from "@five/api-contract/runtime";
import { randomUUID } from "node:crypto";
import type { Pool, PoolClient } from "pg";
import type { DailyContentProduction } from "./content-production.service";
import type {
  EnsureGeneratedDayInput,
  EnsureGeneratedDayStoreResult,
} from "./content-production.store";
import { DAILY_IMAGE_SLOTS } from "./content-production.status";
import { planDailyOutfitCoverage } from "../outfit-library/daily-outfit-coverage";
import { readOutfitCoverageCatalogueSnapshot } from "../outfit-library/postgres-outfit-coverage.reader";
import {
  projectReadyOutfits,
  recordOutfitUseEvent,
  selectOutfitAsset,
} from "../outfit-library/postgres-outfit-generation-completion";
import type { DailyOutfitUse } from "../outfit-library/outfit-library.types";
import type { components } from "@five/api-contract";

/** A catalogue reservation and its exact text/image projection form one operation.
 * No generation task is created here, including when inventory is insufficient. */
export async function ensureLibraryReuseDay(
  pool: Pool,
  input: EnsureGeneratedDayInput,
  readProduction: (client: PoolClient, date: string) => Promise<DailyContentProduction | null>,
): Promise<EnsureGeneratedDayStoreResult> {
  const client = await pool.connect();
  const date = input.production.fortuneDate;
  const occurredAt = input.production.updatedAt;
  try {
    await client.query("BEGIN");
    await client.query("SELECT pg_advisory_xact_lock(hashtextextended($1,0))", [
      "five:outfit-selection",
    ]);
    await client.query("SELECT pg_advisory_xact_lock(hashtextextended($1,0))", [
      `five:day-correction:open:${date}`,
    ]);
    await client.query("SELECT pg_advisory_xact_lock(hashtext($1))", [
      `content-production-day:${date}`,
    ]);
    await client.query("SELECT pg_advisory_xact_lock(hashtext($1))", [
      `content-production:${input.idempotencyKey}`,
    ]);
    const prior = (
      await client.query<{ request_hash: string }>(
        "SELECT request_hash FROM daily_content_production_idempotency WHERE idempotency_key=$1",
        [input.idempotencyKey],
      )
    ).rows[0];
    if (prior && prior.request_hash !== input.requestHash) {
      await client.query("COMMIT");
      return { kind: "idempotency_conflict" };
    }
    const day = (
      await client.query<{
        active_content_version: string | null;
        scheduled_content_version: string | null;
      }>(
        "SELECT active_content_version,scheduled_content_version FROM content_lifecycle_days WHERE fortune_date=$1 FOR UPDATE",
        [date],
      )
    ).rows[0];
    const correction = await client.query(
      "SELECT correction_id FROM day_corrections WHERE fortune_date=$1 AND status IN ('open','applying','submitted') LIMIT 1",
      [date],
    );
    const protectedDate =
      day?.active_content_version != null ||
      day?.scheduled_content_version != null ||
      correction.rowCount !== 0;
    let existing = await readProduction(client, date);
    if (protectedDate || (existing !== null && existing.imagePreparationMode !== "library_reuse")) {
      await client.query("COMMIT");
      return existing === null ? { kind: "protected" } : { kind: "existing", production: existing };
    }
    const created = existing === null;
    const draftId = existing?.draftId ?? input.draft.draftId;
    if (created) {
      await client.query(
        `INSERT INTO content_drafts(draft_id,fortune_date,draft_revision,modules,submitted_content_version,created_at,updated_at,submitted_at)
        VALUES($1,$2,1,$3::jsonb,NULL,$4,$4,NULL)`,
        [draftId, date, JSON.stringify(input.draft.modules), occurredAt],
      );
      await client.query(
        `INSERT INTO daily_content_productions(fortune_date,draft_id,status,completed_image_slots,pending_image_slots,last_error,actor_id,request_id,updated_at,image_preparation_mode)
        VALUES($1,$2,'failed',0,0,'图库搭配尚待准备。',$3,$4,$5,'library_reuse')`,
        [date, draftId, input.actorId, input.requestId, occurredAt],
      );
      for (const channel of input.draft.modules.audience_channels ?? []) {
        for (const slot of DAILY_IMAGE_SLOTS)
          await client.query(
            `INSERT INTO daily_content_image_slot_currents(fortune_date,audience_code,image_slot,current_job_id,generation_revision,updated_at) VALUES($1,$2,$3,NULL,0,$4)`,
            [date, channel.audience.code, slot, occurredAt],
          );
      }
    }
    const draft = (
      await client.query<{
        modules: components["schemas"]["DraftModules"];
        submitted_content_version: string | null;
      }>(
        "SELECT modules,submitted_content_version FROM content_drafts WHERE draft_id=$1 FOR UPDATE",
        [draftId],
      )
    ).rows[0]!;
    if (draft.submitted_content_version !== null) {
      await client.query("COMMIT");
      return { kind: "existing", production: existing! };
    }
    // These rows are the FK parents for profile and withdrawal writes. Locking
    // before the final read prevents inspection/availability races at selection.
    const lockedTemplates = await client.query<{ selected_template_version: string | null }>(
      "SELECT template_id, selected_template_version FROM outfit_templates ORDER BY template_id FOR UPDATE",
    );
    const lockedAssets = await client.query<{ asset_id: string }>(
      "SELECT asset_id FROM daily_image_assets ORDER BY asset_id FOR UPDATE",
    );
    const templateVersions = new Set(
      lockedTemplates.rows.flatMap((row) =>
        row.selected_template_version === null ? [] : [row.selected_template_version],
      ),
    );
    const assetIds = new Set(lockedAssets.rows.map((row) => row.asset_id));
    const catalogue = await readOutfitCoverageCatalogueSnapshot(client, [date]);
    // READ COMMITTED keeps reservations committed by the previous global-lock
    // owner visible. New catalogue rows appearing after the lock scan wait for
    // the next run; they must never be selected without their FK parent lock.
    catalogue.plans = catalogue.plans.filter((entry) =>
      templateVersions.has(entry.plan.templateVersion),
    );
    catalogue.images = catalogue.images.filter((entry) => assetIds.has(entry.image.assetId));
    catalogue.assetRecords = catalogue.assetRecords.filter((entry) =>
      assetIds.has(entry.asset.assetId),
    );
    const currentUses = catalogue.uses.filter(
      ({ use }) =>
        use.draftId === draftId &&
        use.status !== "released" &&
        use.assetId !== null &&
        use.planVersion !== null,
    );
    const fixedSelections = currentUses.flatMap(({ use }) =>
      use.audience?.code === "adult_men" || use.audience?.code === "adult_women"
        ? [
            {
              audienceCode: use.audience.code as "adult_women" | "adult_men",
              imageSlot: use.imageSlot,
              planVersion: use.planVersion!,
              assetId: use.assetId!,
            },
          ]
        : [],
    );
    const planned = planDailyOutfitCoverage({
      fortuneDate: date,
      draftId,
      colorBasisElement: catalogue.days[0]?.colorBasisElement,
      plans: catalogue.plans,
      images: catalogue.images,
      uses: catalogue.uses,
      fixedSelections,
    });
    let changed = false;
    if (planned.searchComplete && planned.fixedSelectionProblems.length === 0)
      for (const channel of planned.channels)
        for (const slot of channel.slots) {
          const choice = slot.selected;
          if (
            choice?.assetId == null ||
            currentUses.some(
              ({ use }) =>
                use.imageSlot === slot.imageSlot && use.audience?.code === channel.audience.code,
            )
          )
            continue;
          const asset = catalogue.assetRecords.find(
            (record) => record.asset.assetId === choice.assetId,
          );
          if (!asset || asset.withdrawn || asset.profileRevision === null)
            throw new Error("Selected catalogue asset lost its fixed profile");
          const reason = "自动准备每日男女穿搭，复用已匹配的完整方案与原图库素材。";
          const use: DailyOutfitUse = {
            useId: `outfit-use-${randomUUID()}`,
            revision: 1,
            fortuneDate: date,
            draftId,
            imageSlot: slot.imageSlot,
            audience: channel.audience,
            planVersion: choice.plan.planVersion,
            assetId: choice.assetId,
            profileRevision: asset.profileRevision,
            contentVersion: null,
            origin: "library",
            status: "reserved",
            reason,
            createdAt: occurredAt,
            updatedAt: occurredAt,
            usedAt: null,
          };
          await client.query(
            `INSERT INTO draft_image_candidates(draft_id,asset_id,fortune_date,image_slot,review_locked,uploaded_at,audience_code) VALUES($1,$2,$3,$4,true,$5,$6)`,
            [draftId, use.assetId, date, use.imageSlot, occurredAt, channel.audience.code],
          );
          await client.query(
            `INSERT INTO daily_outfit_uses(use_id,revision,fortune_date,draft_id,image_slot,plan_version,asset_id,profile_revision,origin,status,reason,created_at,updated_at,audience_code) VALUES($1,1,$2,$3,$4,$5,$6,$7,'library','reserved',$8,$9,$9,$10)`,
            [
              use.useId,
              date,
              draftId,
              use.imageSlot,
              use.planVersion,
              use.assetId,
              use.profileRevision,
              reason,
              occurredAt,
              channel.audience.code,
            ],
          );
          await recordOutfitUseEvent(
            client,
            use,
            "use_reserved",
            input.actorId,
            input.requestId,
            reason,
            occurredAt,
          );
          await selectOutfitAsset(client, {
            draftId,
            imageSlot: use.imageSlot,
            assetId: choice.assetId,
            audience: channel.audience,
            generated: false,
            actorId: input.actorId,
            requestId: input.requestId,
            reason,
            occurredAt,
          });
          changed = true;
        }
    if (changed) {
      const modules = await projectReadyOutfits(client, draftId, date, draft.modules);
      await client.query(
        "UPDATE content_drafts SET modules=$2::jsonb,draft_revision=draft_revision+1,updated_at=$3 WHERE draft_id=$1",
        [draftId, JSON.stringify(modules), occurredAt],
      );
    }
    const gaps = planned.channels.flatMap((channel) =>
      channel.slots
        .filter((slot) => slot.selected === null)
        .map(
          (slot) =>
            `${channel.audience.label}/${slot.imageSlot}: ${slot.blockedByFamilyRotation ? "同日家族轮换限制" : slot.blockedByDailyIdentity ? "同日搭配身份冲突" : slot.reasons.join(",") || "没有可用搭配"}`,
        ),
    );
    const lastError = !planned.searchComplete
      ? "图库搜索未完成，请重试分配；已有选择保持不变。"
      : planned.fixedSelectionProblems.length > 0
        ? `图库已选搭配需要运营处理：${planned.fixedSelectionProblems.map((problem) => problem.reason).join("；")}`.slice(
            0,
            500,
          )
        : gaps.length === 0
          ? null
          : `${planned.searchComplete ? "图库缺口" : "图库搜索未完成"}：${gaps.join("；")}`.slice(
              0,
              500,
            );
    await client.query(
      "UPDATE daily_content_productions SET status=$2,last_error=$3,updated_at=$4 WHERE fortune_date=$1",
      [
        date,
        planned.searchComplete &&
        planned.fixedSelectionProblems.length === 0 &&
        planned.channels.every((channel) =>
          hasDailyImageCoverage(
            channel.slots.filter((slot) => slot.selected !== null).map((slot) => slot.imageSlot),
          ),
        )
          ? "awaiting_review"
          : "failed",
        lastError,
        occurredAt,
      ],
    );
    await client.query(
      `INSERT INTO daily_content_production_idempotency(idempotency_key,fortune_date,request_hash,created_at) VALUES($1,$2,$3,$4) ON CONFLICT(idempotency_key) DO NOTHING`,
      [input.idempotencyKey, date, input.requestHash, occurredAt],
    );
    existing = await readProduction(client, date);
    await client.query("COMMIT");
    if (existing === null) throw new Error("Library production was not saved");
    return { kind: created ? "created" : "existing", production: existing };
  } catch (error) {
    await client.query("ROLLBACK").catch(() => undefined);
    throw error;
  } finally {
    client.release();
  }
}
