import { readFileSync } from "node:fs";
import { resolve } from "node:path";

import { Pool } from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

const databaseUrl = process.env.FIVE_OUTFIT_LIBRARY_TEST_DATABASE_URL;
const describeDatabase = databaseUrl === undefined ? describe.skip : describe;
const time = "2026-09-08T06:00:00.000Z";
const migrationOptions = {
  databaseUrl: databaseUrl!,
  dir: resolve(process.cwd(), "migrations"),
  log: () => undefined,
  migrationsTable: "pgmigrations",
  ignorePattern: "(?!0000(?:0[1-9]|1[0-9]|20)_).*",
} as const;
const fixtures = JSON.parse(
  readFileSync(resolve(process.cwd(), "../../docs/api/examples/outfit-library.json"), "utf8"),
) as Record<string, { example: { value: Record<string, unknown> } }>;

function example(name: string): Record<string, unknown> {
  const fixture = fixtures[name];
  if (fixture === undefined) throw new Error(`Missing example ${name}`);
  return fixture.example.value;
}

describeDatabase("outfit library migration", () => {
  let pool: Pool;

  beforeAll(async () => {
    if (!new URL(databaseUrl!).pathname.startsWith("/five_outfit_test_")) {
      throw new Error("Outfit migration tests require their own disposable database");
    }
    const { runner } = await import("node-pg-migrate");
    // Pin this suite to migration 000020; later migrations are covered by the
    // operations database instead of changing what "down one" means here.
    await runner({ ...migrationOptions, direction: "up" });
    pool = new Pool({ connectionString: databaseUrl, max: 4 });
  });
  afterAll(async () => pool?.end());

  async function migrate(direction: "up" | "down", count?: number): Promise<void> {
    const { runner } = await import("node-pg-migrate");
    await runner({ ...migrationOptions, direction, ...(count === undefined ? {} : { count }) });
  }

  async function seedAsset(id: string, digit: string): Promise<void> {
    const hash = digit.repeat(64);
    await pool.query(
      `INSERT INTO daily_image_assets (asset_id, storage_key, sha256, asset_json, uploaded_at)
       VALUES ($1, $2, $3, $4::jsonb, $5)`,
      [
        id,
        `${digit.repeat(2)}/${hash}.png`,
        hash,
        JSON.stringify({ assetId: id, sha256: hash, originalDate: "2026-08-01" }),
        time,
      ],
    );
  }

  async function seedVersion(
    suffix: string,
    date: string,
    state: "published" | "scheduled" | "superseded" | "approved",
  ): Promise<void> {
    const draftId = `outfit-legacy-draft-${suffix}`;
    const version = `outfit-legacy-version-${suffix}`;
    await pool.query("INSERT INTO content_lifecycle_days (fortune_date) VALUES ($1)", [date]);
    await pool.query(
      `INSERT INTO content_drafts (draft_id, fortune_date, draft_revision, modules, created_at, updated_at)
       VALUES ($1, $2, 1, $3::jsonb, $4, $4)`,
      [draftId, date, JSON.stringify({ original: suffix }), time],
    );
    await pool.query(
      `INSERT INTO content_versions (content_version, draft_id, fortune_date, state, snapshot,
         preflight_checks, created_at, effective_from, effective_to)
       VALUES ($1, $2, $3::date, $4, $5::jsonb, '[]', $6,
         (($3::date - 1) + time '18:00') AT TIME ZONE 'Asia/Shanghai',
         ($3::date + time '18:00') AT TIME ZONE 'Asia/Shanghai')`,
      [version, draftId, date, state, JSON.stringify({ original: suffix, immutable: true }), time],
    );
    await pool.query(
      `UPDATE content_drafts SET submitted_content_version = $2, submitted_at = $3 WHERE draft_id = $1`,
      [draftId, version, time],
    );
    if (state === "published") {
      await pool.query(
        "UPDATE content_lifecycle_days SET active_content_version = $2, lifecycle_revision = 1 WHERE fortune_date = $1",
        [date, version],
      );
    }
    if (state === "scheduled") {
      await pool.query(
        `UPDATE content_lifecycle_days SET scheduled_content_version = $2, schedule_slot_revision = 1,
           scheduled_effective_from = (($1::date - 1) + time '18:00') AT TIME ZONE 'Asia/Shanghai'
         WHERE fortune_date = $1`,
        [date, version],
      );
      await pool.query(
        `INSERT INTO daily_content_productions (fortune_date, draft_id, status, actor_id, request_id, updated_at)
         VALUES ($1, $2, 'generating', 'migration-test', 'legacy-outfit-production', $3)`,
        [date, draftId, time],
      );
      await pool.query(
        `INSERT INTO daily_content_image_jobs (job_id, fortune_date, image_slot, prompt_version, available_at)
         VALUES ('outfit-legacy-job', $1, 'required_primary', 'legacy-outfit-v1', $2)`,
        [date, time],
      );
    }
    if (state === "superseded" || state === "published") {
      await pool.query(
        `INSERT INTO content_lifecycle_audit_events (audit_event_id, action, occurred_at, request_id,
           fortune_date, content_version, actor_id, reason, from_state, to_state, idempotency_key, retain_until)
         VALUES ($1, 'publish', $2, $3, $4, $5, 'migration-test', '历史发布证据', 'approved', 'published', $3,
           $2::timestamptz + interval '366 days')`,
        [`outfit-old-audit-${suffix}`, time, `outfit-request-${suffix}-0001`, date, version],
      );
    }
    const slots = [
      {
        imageSlot: "required_primary",
        coverAssetId: "outfit-old-image-a",
        servedCoverAssetId: "outfit-old-image-a",
        deliveryStatus: "active",
      },
      {
        imageSlot: "required_alternative",
        coverAssetId: "outfit-old-image-b",
        servedCoverAssetId: "outfit-old-image-b",
        deliveryStatus: "active",
      },
    ];
    await pool.query(
      `INSERT INTO daily_image_sets (content_version, fortune_date, lifecycle_revision,
         assets_json, slots_json, created_at) VALUES ($1, $2, 1, '[]', $3::jsonb, $4)`,
      [version, date, JSON.stringify(slots), time],
    );
  }

  async function legacySnapshot(): Promise<unknown> {
    const result = await pool.query<{ value: unknown }>(`
      SELECT jsonb_build_object(
        'drafts', (SELECT jsonb_agg(to_jsonb(d) ORDER BY draft_id) FROM content_drafts d),
        'versions', (SELECT jsonb_agg(to_jsonb(v) ORDER BY content_version) FROM content_versions v),
        'days', (SELECT jsonb_agg(to_jsonb(d) ORDER BY fortune_date) FROM content_lifecycle_days d),
        'assets', (SELECT jsonb_agg(to_jsonb(a) ORDER BY asset_id) FROM daily_image_assets a),
        'images', (SELECT jsonb_agg(to_jsonb(i) ORDER BY content_version) FROM daily_image_sets i),
        'jobs', (SELECT jsonb_agg(to_jsonb(j) - 'outfit_use_id' ORDER BY job_id) FROM daily_content_image_jobs j)
      ) AS value
    `);
    return result.rows[0]?.value;
  }

  it("initializes an empty database and can roll an unused library down and up", async () => {
    const result = await pool.query<{ count: string }>(
      "SELECT count(*)::text AS count FROM pgmigrations WHERE name = '000020_create_outfit_library'",
    );
    expect(result.rows[0]?.count).toBe("1");
    expect((await pool.query("SELECT * FROM outfit_templates")).rows).toEqual([]);
    expect((await pool.query("SELECT * FROM daily_outfit_uses")).rows).toEqual([]);
    await migrate("down", 1);
    expect(
      (await pool.query("SELECT to_regclass('outfit_templates') AS name")).rows[0]?.name,
    ).toBeNull();
    await migrate("up", 1);
  });

  it("upgrades existing content without fabricating plans or modifying source records", async () => {
    await migrate("down", 1);
    await seedAsset("outfit-old-image-a", "a");
    await seedAsset("outfit-old-image-b", "b");
    await seedVersion("history", "2026-09-06", "superseded");
    await seedVersion("active", "2026-09-08", "published");
    await seedVersion("scheduled", "2026-09-09", "scheduled");
    await seedVersion("unpublished", "2026-09-10", "approved");
    const before = await legacySnapshot();
    await migrate("up", 1);
    expect(await legacySnapshot()).toEqual(before);
    expect((await pool.query("SELECT outfit_use_id FROM daily_content_image_jobs")).rows).toEqual([
      { outfit_use_id: null },
    ]);
    expect((await pool.query("SELECT * FROM outfit_image_profile_versions")).rows).toEqual([]);
    const profiles = await pool.query("SELECT current_revision FROM outfit_image_profile_currents");
    expect(profiles.rows).toEqual([{ current_revision: null }, { current_revision: null }]);
    const uses = await pool.query<{
      content_version: string;
      status: string;
      count: string;
      known_plans: string;
      known_profiles: string;
    }>(`
      SELECT content_version, status, count(*)::text AS count,
        count(plan_version)::text AS known_plans, count(profile_revision)::text AS known_profiles
      FROM daily_outfit_uses GROUP BY content_version, status ORDER BY content_version
    `);
    expect(uses.rows).toEqual([
      {
        content_version: "outfit-legacy-version-active",
        status: "published",
        count: "2",
        known_plans: "0",
        known_profiles: "0",
      },
      {
        content_version: "outfit-legacy-version-history",
        status: "released",
        count: "2",
        known_plans: "0",
        known_profiles: "0",
      },
      {
        content_version: "outfit-legacy-version-scheduled",
        status: "reserved",
        count: "2",
        known_plans: "0",
        known_profiles: "0",
      },
    ]);
    const scheduled = await pool.query(
      "SELECT used_at FROM daily_outfit_uses WHERE status = 'reserved'",
    );
    expect(scheduled.rows).toEqual([{ used_at: null }, { used_at: null }]);
  });

  it("does not duplicate imported uses on rerun and safely rebuilds only derived legacy data", async () => {
    const before = await legacySnapshot();
    const originalIds = (await pool.query("SELECT use_id FROM daily_outfit_uses ORDER BY use_id"))
      .rows;
    await migrate("up");
    expect((await pool.query("SELECT use_id FROM daily_outfit_uses ORDER BY use_id")).rows).toEqual(
      originalIds,
    );
    await migrate("down", 1);
    expect(await legacySnapshot()).toEqual(before);
    await migrate("up", 1);
    expect((await pool.query("SELECT use_id FROM daily_outfit_uses ORDER BY use_id")).rows).toEqual(
      originalIds,
    );
  });

  it("protects template ownership, working revisions and immutable concrete plans", async () => {
    const definition = example("templateCreate").definition;
    await pool.query(
      `INSERT INTO outfit_templates (template_id, revision, working_definition, created_at, updated_at)
       VALUES ('outfit-template-001', 1, $1::jsonb, $2, $2), ('outfit-template-other', 1, $1::jsonb, $2, $2)`,
      [JSON.stringify(definition), time],
    );
    await pool.query(
      `INSERT INTO outfit_template_versions (template_version, template_id, family_id, definition, created_at)
       VALUES ('outfit-template-version-001', 'outfit-template-001', 'shirt_straight_trousers', $1::jsonb, $2)`,
      [JSON.stringify(definition), time],
    );
    await expect(
      pool.query(
        `UPDATE outfit_templates SET revision = 2, selected_template_version = 'outfit-template-version-001',
         enabled = true WHERE template_id = 'outfit-template-other'`,
      ),
    ).rejects.toThrow(/foreign key/u);
    await expect(
      pool.query(
        "UPDATE outfit_templates SET revision = 3 WHERE template_id = 'outfit-template-001'",
      ),
    ).rejects.toThrow(/revision/u);
    await pool.query(
      `UPDATE outfit_templates SET revision = 2, selected_template_version = 'outfit-template-version-001',
         enabled = true WHERE template_id = 'outfit-template-001'`,
    );
    await pool.query(
      `INSERT INTO outfit_plans (plan_version, template_version, signature, definition, created_at)
       VALUES ('outfit-plan-version-001', 'outfit-template-version-001', $1, $2::jsonb, $3)`,
      ["1".repeat(64), JSON.stringify(example("plan").definition), time],
    );
    for (const table of ["outfit_template_versions", "outfit_plans"]) {
      await expect(pool.query(`UPDATE ${table} SET definition = '{}'`)).rejects.toThrow(
        /append-only/u,
      );
      await expect(pool.query(`DELETE FROM ${table}`)).rejects.toThrow(/append-only/u);
      await expect(pool.query(`TRUNCATE ${table} CASCADE`)).rejects.toThrow(/append-only/u);
    }
  });

  it("appends classifications and refuses unknown plans or revision rewinds", async () => {
    const definition = example("profileSave").definition;
    await expect(
      pool.query(
        `INSERT INTO outfit_image_profile_versions (asset_id, revision, definition, confirmed, reuse_enabled, created_at)
       VALUES ('outfit-old-image-a', 1, '{"planVersions":["unknown-plan"]}', true, true, $1)`,
        [time],
      ),
    ).rejects.toThrow(/unknown plan/u);
    await expect(
      pool.query(
        `INSERT INTO outfit_image_profile_versions (asset_id, revision, definition, confirmed, reuse_enabled, created_at)
       VALUES ('outfit-old-image-a', 1, '{"planVersions":[]}', true, true, $1)`,
        [time],
      ),
    ).rejects.toThrow(/check constraint/u);
    await pool.query(
      `INSERT INTO outfit_image_profile_versions (asset_id, revision, definition, confirmed, reuse_enabled, created_at)
       VALUES ('outfit-old-image-a', 1, $1::jsonb, true, true, $2)`,
      [JSON.stringify(definition), time],
    );
    await pool.query(
      "UPDATE outfit_image_profile_currents SET current_revision = 1 WHERE asset_id = 'outfit-old-image-a'",
    );
    await expect(
      pool.query(
        "UPDATE outfit_image_profile_currents SET current_revision = null WHERE asset_id = 'outfit-old-image-a'",
      ),
    ).rejects.toThrow(/revision/u);
    await expect(
      pool.query("DELETE FROM outfit_image_profile_currents WHERE asset_id = 'outfit-old-image-a'"),
    ).rejects.toThrow(/cannot be deleted/u);
    await expect(
      pool.query("UPDATE outfit_image_profile_versions SET confirmed = false"),
    ).rejects.toThrow(/append-only/u);
  });

  async function nativeUse(id: string, slot = "required_primary"): Promise<void> {
    await pool.query(
      `INSERT INTO daily_outfit_uses (use_id, revision, fortune_date, draft_id, image_slot,
         plan_version, asset_id, profile_revision, origin, status, reason, created_at, updated_at)
       VALUES ($1, 1, '2026-09-11', 'outfit-native-draft', $2, 'outfit-plan-version-001',
         'outfit-old-image-a', 1, 'library', 'reserved', '测试日期预留', $3, $3)`,
      [id, slot, time],
    );
  }

  it("enforces date ownership, one live slot and distinct native covers", async () => {
    await pool.query(
      `INSERT INTO content_drafts (draft_id, fortune_date, draft_revision, modules, created_at, updated_at)
       VALUES ('outfit-native-draft', '2026-09-11', 1, '{}', $1, $1)`,
      [time],
    );
    await nativeUse("outfit-native-use");
    await pool.query(
      `INSERT INTO outfit_plans (plan_version, template_version, signature, definition, created_at)
       SELECT 'outfit-plan-unclassified', template_version, signature, definition, created_at
         FROM outfit_plans WHERE plan_version = 'outfit-plan-version-001'`,
    );
    await expect(
      pool.query(
        `INSERT INTO daily_outfit_uses (use_id, revision, fortune_date, draft_id, image_slot,
           plan_version, asset_id, profile_revision, origin, status, reason, created_at, updated_at)
         VALUES ('outfit-wrong-plan', 1, '2026-09-11', 'outfit-native-draft', 'required_alternative',
           'outfit-plan-unclassified', 'outfit-old-image-a', 1, 'library', 'reserved', '错误方案绑定', $1, $1)`,
        [time],
      ),
    ).rejects.toThrow(/does not match its image classification/u);
    await expect(nativeUse("outfit-native-duplicate")).rejects.toThrow(/duplicate key/u);
    await expect(
      nativeUse("outfit-native-duplicate-cover", "required_alternative"),
    ).rejects.toThrow(/duplicate key/u);
    await expect(
      pool.query(
        "UPDATE daily_outfit_uses SET revision = 2, fortune_date = '2026-09-12' WHERE use_id = 'outfit-native-use'",
      ),
    ).rejects.toThrow(/ownership/u);
    await expect(
      pool.query(
        "UPDATE daily_outfit_uses SET revision = 2, profile_revision = 2 WHERE use_id = 'outfit-native-use'",
      ),
    ).rejects.toThrow(/classification|identity|foreign key/u);
    await expect(
      pool.query(
        "UPDATE daily_outfit_uses SET revision = 2, status = 'published' WHERE use_id = 'outfit-native-use'",
      ),
    ).rejects.toThrow(/check constraint/u);
  });

  it("releases a reservation without deleting history or changing the original image", async () => {
    const before = (
      await pool.query(
        "SELECT asset_json FROM daily_image_assets WHERE asset_id = 'outfit-old-image-a'",
      )
    ).rows;
    await pool.query(
      `UPDATE daily_outfit_uses SET revision = 2, status = 'released', reason = '取消预留'
       WHERE use_id = 'outfit-native-use'`,
    );
    await nativeUse("outfit-native-replacement");
    await expect(
      pool.query(
        "UPDATE daily_outfit_uses SET revision = 3, status = 'reserved' WHERE use_id = 'outfit-native-use'",
      ),
    ).rejects.toThrow(/transition/u);
    await expect(
      pool.query("DELETE FROM daily_outfit_uses WHERE use_id = 'outfit-native-use'"),
    ).rejects.toThrow(/cannot be deleted/u);
    expect(
      (
        await pool.query(
          "SELECT asset_json FROM daily_image_assets WHERE asset_id = 'outfit-old-image-a'",
        )
      ).rows,
    ).toEqual(before);
  });

  it("binds generation jobs to the reserved plan instead of whichever plan is currently selected", async () => {
    await pool.query(
      `INSERT INTO daily_outfit_uses (use_id, revision, fortune_date, draft_id, image_slot,
         plan_version, origin, status, reason, created_at, updated_at)
       VALUES ('outfit-generation-use', 1, '2026-09-11', 'outfit-native-draft', 'optional',
         'outfit-plan-version-001', 'generated', 'reserved', '按固定方案补图', $1, $1)`,
      [time],
    );
    await pool.query(
      `INSERT INTO daily_content_productions (fortune_date, draft_id, status, actor_id, request_id, updated_at)
       VALUES ('2026-09-11', 'outfit-native-draft', 'generating', 'migration-test', 'outfit-generation-request', $1)`,
      [time],
    );
    await expect(
      pool.query(
        `INSERT INTO daily_content_image_jobs (job_id, fortune_date, image_slot, prompt_version, available_at, outfit_use_id)
       VALUES ('outfit-wrong-job', '2026-09-11', 'required_primary', 'outfit-plan-v1', $1, 'outfit-generation-use')`,
        [time],
      ),
    ).rejects.toThrow(/does not belong to its reserved plan/u);
    await pool.query(
      `INSERT INTO daily_content_image_jobs (job_id, fortune_date, image_slot, prompt_version, available_at, outfit_use_id)
       VALUES ('outfit-generation-job', '2026-09-11', 'optional', 'outfit-plan-v1', $1, 'outfit-generation-use')`,
      [time],
    );
    await expect(
      pool.query(
        "UPDATE daily_content_image_jobs SET outfit_use_id = null WHERE job_id = 'outfit-generation-job'",
      ),
    ).rejects.toThrow(/binding is immutable/u);
    await expect(
      pool.query(
        "UPDATE daily_content_image_jobs SET image_slot = 'required_primary' WHERE job_id = 'outfit-generation-job'",
      ),
    ).rejects.toThrow(/binding is immutable/u);
    await pool.query(
      "UPDATE daily_outfit_uses SET revision = 2, status = 'released' WHERE use_id = 'outfit-generation-use'",
    );
    // Cancellation must remain possible after the selected use has been released.
    await pool.query(
      "UPDATE daily_content_image_jobs SET status = 'failed' WHERE job_id = 'outfit-generation-job'",
    );
    expect(
      (
        await pool.query(
          "SELECT outfit_use_id FROM daily_content_image_jobs WHERE job_id = 'outfit-generation-job'",
        )
      ).rows,
    ).toEqual([{ outfit_use_id: "outfit-generation-use" }]);
  });

  it("keeps import audit append-only and refuses rollback once authored records exist", async () => {
    const count = await pool.query<{ count: string }>(
      "SELECT count(*)::text AS count FROM outfit_library_events",
    );
    expect(count.rows[0]?.count).toBe("6");
    await expect(
      pool.query("UPDATE outfit_library_events SET reason = 'overwrite'"),
    ).rejects.toThrow(/append-only/u);
    await expect(pool.query("TRUNCATE outfit_library_events")).rejects.toThrow(/append-only/u);
    await expect(migrate("down", 1)).rejects.toThrow(/Cannot roll back outfit library/u);
    expect(
      (await pool.query("SELECT plan_version FROM outfit_plans ORDER BY plan_version")).rows,
    ).toEqual([
      { plan_version: "outfit-plan-unclassified" },
      { plan_version: "outfit-plan-version-001" },
    ]);
  });
});
