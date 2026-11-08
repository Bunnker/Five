import type { components } from "@five/api-contract";
import { isAdminImageAsset } from "@five/api-contract/runtime";
import type { Pool, PoolClient } from "pg";

import { resolveDayColorBasis } from "../calendar/day-color-basis";
import { imageReuseReasons } from "./outfit-library.rules";
import type { OutfitImageProfileVersion, OutfitPlan } from "./outfit-library.types";
import { isOutfitSchema } from "./outfit-library.validation";
import { readOutfitPublicationReceipts } from "./outfit-publication-receipts";
import type {
  OutfitUseEvidence,
  SelectableOutfitImage,
  SelectableOutfitPlan,
} from "./outfit-selection";
import { withCurrentImageInspections } from "./postgres-image-inspection-projection";
import { OUTFIT_USE_JSON } from "./postgres-outfit-use-json";

type StoredTime = Date | string;
type Element = components["schemas"]["ElementCode"];

export type OutfitCoverageDay = {
  fortuneDate: string;
  colorBasisElement: Element;
  colorBasisSource: "correction" | "production" | "active_content" | "automatic";
  colorBasisDecisionId: string | null;
  draftId: string | null;
};

export type OutfitCoverageCatalogue = {
  plans: SelectableOutfitPlan[];
  images: SelectableOutfitImage[];
  uses: OutfitUseEvidence[];
  days: OutfitCoverageDay[];
  assetRecords: {
    asset: components["schemas"]["AdminImageAsset"];
    storageKey: string;
    profileRevision: number | null;
    withdrawn: boolean;
  }[];
};

type PlanRow = {
  plan_version: string;
  template_version: string;
  definition: unknown;
  signature: string;
  created_at: StoredTime;
  enabled: boolean;
  selected_template_version: string | null;
};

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

function iso(value: StoredTime): string {
  return (value instanceof Date ? value : new Date(value)).toISOString();
}

function planValue(row: PlanRow): SelectableOutfitPlan {
  const plan: unknown = {
    planVersion: row.plan_version,
    templateVersion: row.template_version,
    definition: row.definition,
    signature: row.signature,
    createdAt: iso(row.created_at),
  };
  if (!isOutfitSchema("OutfitPlan", plan))
    throw new Error("Stored outfit plan violates its contract");
  return {
    plan: plan as OutfitPlan,
    enabled: row.enabled,
    selectedTemplateVersion: row.selected_template_version,
  };
}

function imageValue(row: ImageRow): SelectableOutfitImage {
  let profile: OutfitImageProfileVersion | null = null;
  if (row.current_revision !== null) {
    const value: unknown = {
      revision: Number(row.current_revision),
      definition: row.definition,
      confirmed: row.confirmed,
      reuseEnabled: row.reuse_enabled,
      createdAt: iso(row.profile_created_at!),
    };
    if (!isOutfitSchema("OutfitImageProfileVersion", value))
      throw new Error("Stored image classification violates its contract");
    profile = value;
  }
  const reasons = imageReuseReasons(row.asset_json, profile, row.withdrawn);
  return {
    image: {
      assetId: row.asset_id,
      revision: Number(row.current_revision ?? 0),
      previewUrl: `/admin/api/v1/image-assets/${encodeURIComponent(row.asset_id)}/preview`,
      profile,
      reuseEligibility: { eligible: reasons.length === 0, reasons },
      lastUsedDate: row.last_used_date,
      reservedDates: row.reserved_dates.slice(0, 62),
    },
    sha256: row.sha256,
    deliverable: row.storage_key.trim().length > 0 && !row.withdrawn,
    // A catalogue audit cannot claim generation ownership for a future draft.
    ownGenerationPlanVersions: [],
  };
}

async function readCatalogue(client: PoolClient): Promise<Omit<OutfitCoverageCatalogue, "days">> {
  const plans = (
    await client.query<PlanRow>(
      `SELECT plan.*,template.enabled,template.selected_template_version
       FROM outfit_plans plan
       JOIN outfit_template_versions version ON version.template_version=plan.template_version
       JOIN outfit_templates template ON template.template_id=version.template_id
       ORDER BY plan.plan_version`,
    )
  ).rows.map(planValue);
  // Keep the same SHA-wide withdrawal, current classification and inspection
  // projections as the live selection path. An alias cannot evade a withdrawal.
  const imageRows = await withCurrentImageInspections(
    client,
    (
      await client.query<ImageRow>(
        `SELECT asset.asset_id,asset.sha256,asset.storage_key,asset.asset_json,current.current_revision,
         profile.definition,profile.confirmed,profile.reuse_enabled,profile.created_at AS profile_created_at,
         EXISTS(SELECT 1 FROM image_asset_withdrawal_events withdrawal
           JOIN daily_image_assets blocked ON blocked.asset_id=withdrawal.asset_id
           WHERE blocked.sha256=asset.sha256) AS withdrawn,
         (SELECT max(observed.date)::text FROM (
           SELECT (event.snapshot->>'fortuneDate')::date AS date FROM outfit_library_events event
             WHERE event.resource_kind='use' AND event.snapshot->'servedAssetIds' @> jsonb_build_array(asset.asset_id)
           UNION ALL SELECT (event.snapshot->>'fortuneDate')::date FROM outfit_library_events event
             WHERE event.resource_kind='use' AND event.action='legacy_import' AND event.snapshot->>'assetId'=asset.asset_id
               AND jsonb_typeof(event.snapshot->'usedAt')='string'
         ) observed) AS last_used_date,
         ARRAY(SELECT DISTINCT usage.fortune_date::text FROM daily_outfit_uses usage
           WHERE usage.asset_id=asset.asset_id AND usage.status='reserved'
           ORDER BY usage.fortune_date::text) AS reserved_dates
         FROM daily_image_assets asset
         LEFT JOIN outfit_image_profile_currents current ON current.asset_id=asset.asset_id
         LEFT JOIN outfit_image_profile_versions profile
           ON profile.asset_id=current.asset_id AND profile.revision=current.current_revision
         ORDER BY asset.asset_id`,
      )
    ).rows,
  );
  const rows = (
    await client.query<{
      value: unknown;
      signature: string | null;
      family_id: string | null;
      image_group_id: string | null;
      sha256: string | null;
    }>(
      `SELECT ${OUTFIT_USE_JSON.replaceAll("usage.audience_code", "COALESCE(to_jsonb(usage)->>'audience_code','legacy')")} AS value,plan.signature,plan.definition->>'familyId' AS family_id,
       profile.definition->>'imageGroupId' AS image_group_id,asset.sha256
       FROM daily_outfit_uses usage
       LEFT JOIN outfit_plans plan ON plan.plan_version=usage.plan_version
       LEFT JOIN daily_image_assets asset ON asset.asset_id=usage.asset_id
       LEFT JOIN outfit_image_profile_versions profile
         ON profile.asset_id=usage.asset_id AND profile.revision=usage.profile_revision
       WHERE usage.status IN ('published','reserved','replacement_required') OR usage.used_at IS NOT NULL
       ORDER BY usage.fortune_date,usage.use_id`,
    )
  ).rows;
  const uses: OutfitUseEvidence[] = rows.map((row) => {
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
    if (receipt === undefined) continue;
    entry.publishedImages = receipt.images;
    entry.use = { ...entry.use, publishedAssetIds: receipt.assetIds };
  }
  return {
    plans,
    images: imageRows.map(imageValue),
    uses,
    assetRecords: imageRows.flatMap((row) =>
      isAdminImageAsset(row.asset_json)
        ? [
            {
              asset: row.asset_json,
              storageKey: row.storage_key,
              profileRevision: row.current_revision === null ? null : Number(row.current_revision),
              withdrawn: row.withdrawn,
            },
          ]
        : [],
    ),
  };
}

async function readDays(
  client: PoolClient,
  fortuneDates: readonly string[],
): Promise<OutfitCoverageDay[]> {
  const rows = (
    await client.query<{
      fortune_date: string;
      correction_draft_id: string | null;
      correction_modules: unknown;
      production_draft_id: string | null;
      production_modules: unknown;
      active_draft_id: string | null;
      active_modules: unknown;
    }>(
      `SELECT requested.fortune_date::text,correction_draft.draft_id AS correction_draft_id,
       correction_draft.modules AS correction_modules,
       CASE WHEN production_draft.submitted_content_version IS NULL OR production_version.content_version IS NOT NULL
         THEN production_draft.draft_id END AS production_draft_id,
       CASE WHEN production_draft.submitted_content_version IS NULL THEN production_draft.modules
         ELSE production_version.snapshot END AS production_modules,
       active.draft_id AS active_draft_id,active.snapshot AS active_modules
       FROM unnest($1::date[]) requested(fortune_date)
       LEFT JOIN day_corrections correction ON correction.fortune_date=requested.fortune_date
         AND correction.status='open'
       LEFT JOIN content_drafts correction_draft ON correction_draft.draft_id=correction.draft_id
         AND correction_draft.fortune_date=requested.fortune_date
         AND correction_draft.submitted_content_version IS NULL
       LEFT JOIN content_lifecycle_days day ON day.fortune_date=requested.fortune_date
       LEFT JOIN daily_content_productions production ON production.fortune_date=requested.fortune_date
       LEFT JOIN content_drafts production_draft ON production_draft.draft_id=production.draft_id
         AND production_draft.fortune_date=requested.fortune_date
       LEFT JOIN content_versions production_version
         ON production_version.content_version=production_draft.submitted_content_version
         AND production_version.fortune_date=requested.fortune_date
         AND production_version.state IN ('approved','scheduled')
       LEFT JOIN content_versions active ON active.content_version=day.active_content_version
         AND active.fortune_date=requested.fortune_date
       ORDER BY requested.fortune_date`,
      [[...fortuneDates]],
    )
  ).rows;
  return rows.map((row) => {
    const draftId = row.correction_draft_id ?? row.active_draft_id ?? row.production_draft_id;
    const modules =
      row.correction_draft_id !== null
        ? row.correction_modules
        : row.active_draft_id !== null
          ? row.active_modules
          : row.production_modules;
    if (draftId !== null && !isOutfitSchema("DraftModules", modules))
      throw new Error(`Stored draft modules violate their contract for ${row.fortune_date}`);
    const decision = isOutfitSchema("DraftModules", modules)
      ? modules.calendar_algorithm?.colorBasis
      : undefined;
    const basis = resolveDayColorBasis(row.fortune_date, decision);
    if (basis === null) throw new Error(`Invalid day color basis for ${row.fortune_date}`);
    return {
      fortuneDate: row.fortune_date,
      colorBasisElement: basis.element,
      colorBasisSource:
        row.correction_draft_id !== null
          ? "correction"
          : row.active_draft_id !== null
            ? "active_content"
            : row.production_draft_id !== null
              ? "production"
              : "automatic",
      colorBasisDecisionId: decision?.decisionId ?? null,
      draftId,
    };
  });
}

/** Caller owns transaction isolation/locks; this reader performs only SELECTs. */
export async function readOutfitCoverageCatalogueSnapshot(
  client: PoolClient,
  fortuneDates: readonly string[],
): Promise<OutfitCoverageCatalogue> {
  const catalogue = await readCatalogue(client);
  const days = await readDays(client, [...new Set(fortuneDates)].sort());
  return { ...catalogue, days };
}

/** One consistent snapshot; no locks, jobs, migrations or business writes. */
export async function readOutfitCoverageCatalogue(
  pool: Pool,
  fortuneDates: readonly string[],
): Promise<OutfitCoverageCatalogue> {
  const client = await pool.connect();
  try {
    await client.query("BEGIN TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY");
    const catalogue = await readOutfitCoverageCatalogueSnapshot(client, fortuneDates);
    await client.query("COMMIT");
    return catalogue;
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}
