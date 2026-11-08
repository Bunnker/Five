import type { MigrationBuilder } from "node-pg-migrate";

const immutableTables = [
  "outfit_template_versions",
  "outfit_plans",
  "outfit_image_profile_versions",
  "outfit_library_events",
  "outfit_library_idempotency",
] as const;

export function up(pgm: MigrationBuilder): void {
  pgm.sql(`
    CREATE TABLE outfit_templates (
      template_id varchar(80) PRIMARY KEY CHECK (length(template_id) BETWEEN 1 AND 80),
      revision bigint NOT NULL CHECK (revision BETWEEN 1 AND 9007199254740991),
      working_definition jsonb NOT NULL CHECK (jsonb_typeof(working_definition) = 'object'),
      selected_template_version varchar(80),
      enabled boolean NOT NULL DEFAULT false,
      created_at timestamptz NOT NULL,
      updated_at timestamptz NOT NULL CHECK (updated_at >= created_at),
      CHECK (NOT enabled OR selected_template_version IS NOT NULL)
    );
    CREATE INDEX outfit_templates_updated_idx
      ON outfit_templates (updated_at DESC, template_id);

    CREATE TABLE outfit_template_versions (
      template_version varchar(80) PRIMARY KEY CHECK (length(template_version) BETWEEN 1 AND 80),
      template_id varchar(80) NOT NULL REFERENCES outfit_templates(template_id),
      family_id varchar(64) NOT NULL CHECK (family_id ~ '^[a-z][a-z0-9_:-]*$'),
      definition jsonb NOT NULL CHECK (jsonb_typeof(definition) = 'object'),
      created_at timestamptz NOT NULL,
      CHECK ((definition ->> 'familyId' = family_id) IS TRUE),
      UNIQUE (template_id, template_version)
    );
    ALTER TABLE outfit_templates ADD CONSTRAINT outfit_templates_selected_version_fkey
      FOREIGN KEY (template_id, selected_template_version)
      REFERENCES outfit_template_versions(template_id, template_version)
      DEFERRABLE INITIALLY IMMEDIATE;

    CREATE TABLE outfit_plans (
      plan_version varchar(80) PRIMARY KEY CHECK (length(plan_version) BETWEEN 1 AND 80),
      template_version varchar(80) NOT NULL REFERENCES outfit_template_versions(template_version),
      signature char(64) NOT NULL CHECK (signature ~ '^[0-9a-f]{64}$'),
      definition jsonb NOT NULL CHECK (jsonb_typeof(definition) = 'object'),
      created_at timestamptz NOT NULL
    );
    CREATE INDEX outfit_plans_template_idx ON outfit_plans (template_version, plan_version);
    CREATE INDEX outfit_plans_signature_idx ON outfit_plans (signature, plan_version);
    CREATE INDEX outfit_plans_created_idx ON outfit_plans (created_at DESC, plan_version);

    CREATE TABLE outfit_image_profile_versions (
      asset_id varchar(80) NOT NULL REFERENCES daily_image_assets(asset_id),
      revision bigint NOT NULL CHECK (revision BETWEEN 1 AND 9007199254740991),
      definition jsonb NOT NULL CHECK (jsonb_typeof(definition) = 'object'),
      confirmed boolean NOT NULL,
      reuse_enabled boolean NOT NULL,
      created_at timestamptz NOT NULL,
      PRIMARY KEY (asset_id, revision),
      CHECK ((jsonb_typeof(definition -> 'planVersions') = 'array') IS TRUE),
      CHECK (NOT confirmed OR jsonb_array_length(definition -> 'planVersions') > 0)
    );
    CREATE INDEX outfit_image_profile_definition_idx
      ON outfit_image_profile_versions USING gin (definition jsonb_path_ops);

    CREATE TABLE outfit_image_profile_currents (
      asset_id varchar(80) PRIMARY KEY REFERENCES daily_image_assets(asset_id) ON DELETE CASCADE,
      current_revision bigint,
      FOREIGN KEY (asset_id, current_revision)
        REFERENCES outfit_image_profile_versions(asset_id, revision),
      CHECK (current_revision IS NULL OR current_revision BETWEEN 1 AND 9007199254740991)
    );

    CREATE TABLE daily_outfit_uses (
      use_id varchar(80) PRIMARY KEY CHECK (length(use_id) BETWEEN 1 AND 80),
      revision bigint NOT NULL CHECK (revision BETWEEN 1 AND 9007199254740991),
      fortune_date date NOT NULL,
      draft_id varchar(80) NOT NULL REFERENCES content_drafts(draft_id),
      image_slot varchar(32) NOT NULL
        CHECK (image_slot IN ('required_primary', 'required_alternative', 'optional')),
      plan_version varchar(80) REFERENCES outfit_plans(plan_version),
      asset_id varchar(80) REFERENCES daily_image_assets(asset_id),
      profile_revision bigint,
      content_version varchar(80) REFERENCES content_versions(content_version),
      origin varchar(24) NOT NULL CHECK (origin IN ('library', 'generated', 'legacy_import')),
      status varchar(24) NOT NULL
        CHECK (status IN ('reserved', 'published', 'released', 'replacement_required')),
      reason varchar(2000) NOT NULL CHECK (length(btrim(reason)) BETWEEN 1 AND 2000),
      created_at timestamptz NOT NULL,
      updated_at timestamptz NOT NULL CHECK (updated_at >= created_at),
      used_at timestamptz,
      FOREIGN KEY (asset_id, profile_revision)
        REFERENCES outfit_image_profile_versions(asset_id, revision),
      CHECK (profile_revision IS NULL OR asset_id IS NOT NULL),
      CHECK (origin = 'legacy_import' OR plan_version IS NOT NULL),
      CHECK (origin <> 'library' OR (asset_id IS NOT NULL AND profile_revision IS NOT NULL)),
      CHECK (origin <> 'legacy_import' OR (
        asset_id IS NOT NULL AND content_version IS NOT NULL
        AND plan_version IS NULL AND profile_revision IS NULL
      )),
      CHECK (status <> 'published' OR (content_version IS NOT NULL AND asset_id IS NOT NULL)),
      CHECK (used_at IS NULL OR content_version IS NOT NULL)
    );
    CREATE UNIQUE INDEX daily_outfit_uses_open_slot_idx
      ON daily_outfit_uses (draft_id, image_slot)
      WHERE status IN ('reserved', 'published', 'replacement_required');
    CREATE UNIQUE INDEX daily_outfit_uses_distinct_covers_idx
      ON daily_outfit_uses (draft_id, asset_id)
      WHERE asset_id IS NOT NULL AND status IN ('reserved', 'published', 'replacement_required')
        AND origin <> 'legacy_import';
    CREATE INDEX daily_outfit_uses_date_idx
      ON daily_outfit_uses (fortune_date, use_id);
    CREATE INDEX daily_outfit_uses_asset_date_idx
      ON daily_outfit_uses (asset_id, fortune_date, status);
    CREATE INDEX daily_outfit_uses_plan_date_idx
      ON daily_outfit_uses (plan_version, fortune_date, status);
    CREATE UNIQUE INDEX daily_outfit_uses_legacy_source_idx
      ON daily_outfit_uses (content_version, image_slot, asset_id)
      WHERE origin = 'legacy_import';

    ALTER TABLE daily_content_image_jobs ADD COLUMN outfit_use_id varchar(80)
      REFERENCES daily_outfit_uses(use_id);
    ALTER TABLE day_correction_image_jobs ADD COLUMN outfit_use_id varchar(80)
      REFERENCES daily_outfit_uses(use_id);
    CREATE INDEX daily_content_image_jobs_outfit_use_idx ON daily_content_image_jobs(outfit_use_id)
      WHERE outfit_use_id IS NOT NULL;
    CREATE INDEX day_correction_image_jobs_outfit_use_idx ON day_correction_image_jobs(outfit_use_id)
      WHERE outfit_use_id IS NOT NULL;

    CREATE FUNCTION protect_outfit_image_job_binding() RETURNS trigger
    LANGUAGE plpgsql AS $$
    DECLARE owner_draft varchar(80);
    BEGIN
      IF TG_OP = 'UPDATE' AND OLD.outfit_use_id IS NOT NULL THEN
        IF OLD.outfit_use_id IS DISTINCT FROM NEW.outfit_use_id
          OR OLD.fortune_date IS DISTINCT FROM NEW.fortune_date
          OR OLD.image_slot IS DISTINCT FROM NEW.image_slot
          OR (TG_TABLE_NAME = 'day_correction_image_jobs'
            AND to_jsonb(OLD) ->> 'draft_id' IS DISTINCT FROM to_jsonb(NEW) ->> 'draft_id') THEN
          RAISE EXCEPTION 'outfit image job binding is immutable';
        END IF;
        RETURN NEW;
      END IF;
      IF NEW.outfit_use_id IS NULL THEN RETURN NEW; END IF;
      IF NEW.status <> 'queued' OR NEW.attempts <> 0 THEN
        RAISE EXCEPTION 'outfit image job binding requires a new queued attempt';
      END IF;
      IF TG_OP = 'UPDATE' AND (OLD.status <> 'queued' OR OLD.attempts <> 0) THEN
        RAISE EXCEPTION 'cannot bind an already attempted outfit image job';
      END IF;
      IF TG_TABLE_NAME = 'daily_content_image_jobs' THEN
        SELECT draft_id INTO owner_draft FROM daily_content_productions
          WHERE fortune_date = NEW.fortune_date;
      ELSE
        owner_draft := NEW.draft_id;
      END IF;
      IF NOT EXISTS (
        SELECT 1 FROM daily_outfit_uses WHERE use_id = NEW.outfit_use_id
          AND draft_id = owner_draft AND fortune_date = NEW.fortune_date
          AND image_slot = NEW.image_slot AND origin = 'generated'
          AND plan_version IS NOT NULL AND status = 'reserved'
      ) THEN
        RAISE EXCEPTION 'outfit image job does not belong to its reserved plan';
      END IF;
      RETURN NEW;
    END;
    $$;
    CREATE TRIGGER daily_content_image_jobs_outfit_binding BEFORE INSERT OR UPDATE ON daily_content_image_jobs
      FOR EACH ROW EXECUTE FUNCTION protect_outfit_image_job_binding();
    CREATE TRIGGER day_correction_image_jobs_outfit_binding BEFORE INSERT OR UPDATE ON day_correction_image_jobs
      FOR EACH ROW EXECUTE FUNCTION protect_outfit_image_job_binding();

    CREATE TABLE outfit_library_events (
      event_id varchar(80) PRIMARY KEY CHECK (length(event_id) BETWEEN 1 AND 80),
      resource_kind varchar(24) NOT NULL CHECK (resource_kind IN ('template', 'plan', 'image', 'use')),
      resource_id varchar(80) NOT NULL CHECK (length(resource_id) BETWEEN 1 AND 80),
      resource_revision bigint NOT NULL CHECK (resource_revision BETWEEN 1 AND 9007199254740991),
      action varchar(40) NOT NULL CHECK (action IN (
        'template_created', 'template_saved', 'template_frozen', 'template_availability_changed',
        'plan_created', 'image_profile_saved', 'use_reserved', 'use_image_attached',
        'use_published', 'use_released', 'use_replacement_required', 'legacy_import'
      )),
      snapshot jsonb NOT NULL CHECK (jsonb_typeof(snapshot) = 'object'),
      actor_id varchar(80) NOT NULL CHECK (length(btrim(actor_id)) BETWEEN 1 AND 80),
      reason varchar(2000) NOT NULL CHECK (length(btrim(reason)) BETWEEN 1 AND 2000),
      request_id varchar(128) NOT NULL CHECK (length(request_id) BETWEEN 8 AND 128),
      occurred_at timestamptz NOT NULL,
      UNIQUE (resource_kind, resource_id, resource_revision)
    );
    CREATE INDEX outfit_library_events_resource_idx
      ON outfit_library_events (resource_kind, resource_id, resource_revision DESC);

    CREATE TABLE outfit_library_idempotency (
      actor_id varchar(80) NOT NULL CHECK (length(btrim(actor_id)) BETWEEN 1 AND 80),
      operation varchar(40) NOT NULL CHECK (operation IN (
        'create_template', 'save_template', 'freeze_template', 'set_template_availability',
        'create_plan', 'save_image_profile', 'select_day_outfit'
      )),
      resource_id varchar(80) NOT NULL CHECK (length(resource_id) BETWEEN 1 AND 80),
      idempotency_key varchar(128) NOT NULL CHECK (idempotency_key ~ '^[-A-Za-z0-9_:.]{16,128}$'),
      request_hash char(64) NOT NULL CHECK (request_hash ~ '^[0-9a-f]{64}$'),
      response_status integer NOT NULL CHECK (response_status IN (200, 201, 202)),
      response_json jsonb NOT NULL CHECK (jsonb_typeof(response_json) = 'object'),
      response_etag varchar(256),
      created_at timestamptz NOT NULL,
      PRIMARY KEY (actor_id, operation, resource_id, idempotency_key)
    );

    CREATE FUNCTION protect_outfit_template_working_copy() RETURNS trigger
    LANGUAGE plpgsql AS $$
    BEGIN
      IF TG_OP = 'DELETE' THEN
        RAISE EXCEPTION 'outfit templates cannot be deleted';
      END IF;
      IF OLD.template_id IS DISTINCT FROM NEW.template_id
        OR OLD.created_at IS DISTINCT FROM NEW.created_at
        OR NEW.revision <> OLD.revision + 1
        OR NEW.updated_at < OLD.updated_at THEN
        RAISE EXCEPTION 'outfit template identity or revision is invalid';
      END IF;
      RETURN NEW;
    END;
    $$;
    CREATE TRIGGER outfit_templates_protected BEFORE UPDATE OR DELETE ON outfit_templates
      FOR EACH ROW EXECUTE FUNCTION protect_outfit_template_working_copy();

    CREATE FUNCTION validate_outfit_image_profile() RETURNS trigger
    LANGUAGE plpgsql AS $$
    BEGIN
      IF EXISTS (
        SELECT 1 FROM jsonb_array_elements_text(NEW.definition -> 'planVersions') AS item(plan_version)
        WHERE NOT EXISTS (SELECT 1 FROM outfit_plans AS plan WHERE plan.plan_version = item.plan_version)
      ) THEN
        RAISE EXCEPTION 'outfit image classification references an unknown plan';
      END IF;
      RETURN NEW;
    END;
    $$;
    CREATE TRIGGER outfit_image_profile_plan_membership BEFORE INSERT ON outfit_image_profile_versions
      FOR EACH ROW EXECUTE FUNCTION validate_outfit_image_profile();

    CREATE FUNCTION protect_outfit_image_profile_current() RETURNS trigger
    LANGUAGE plpgsql AS $$
    BEGIN
      IF TG_OP = 'DELETE' THEN
        IF OLD.current_revision IS NOT NULL THEN
          RAISE EXCEPTION 'confirmed outfit image classification pointer cannot be deleted';
        END IF;
        RETURN OLD;
      END IF;
      IF NEW.asset_id IS DISTINCT FROM OLD.asset_id
        OR NEW.current_revision IS NULL
        OR NEW.current_revision <> COALESCE(OLD.current_revision, 0) + 1 THEN
        RAISE EXCEPTION 'outfit image classification revision is invalid';
      END IF;
      RETURN NEW;
    END;
    $$;
    CREATE TRIGGER outfit_image_profile_currents_protected BEFORE UPDATE OR DELETE ON outfit_image_profile_currents
      FOR EACH ROW EXECUTE FUNCTION protect_outfit_image_profile_current();

    CREATE FUNCTION protect_daily_outfit_use() RETURNS trigger
    LANGUAGE plpgsql AS $$
    BEGIN
      IF TG_OP = 'DELETE' THEN
        RAISE EXCEPTION 'daily outfit use history cannot be deleted';
      END IF;
      IF NOT EXISTS (
        SELECT 1 FROM content_drafts WHERE draft_id = NEW.draft_id AND fortune_date = NEW.fortune_date
      ) OR (NEW.content_version IS NOT NULL AND NOT EXISTS (
        SELECT 1 FROM content_versions WHERE content_version = NEW.content_version
          AND draft_id = NEW.draft_id AND fortune_date = NEW.fortune_date
      )) THEN
        RAISE EXCEPTION 'daily outfit use date or content ownership is invalid';
      END IF;
      IF NEW.profile_revision IS NOT NULL AND NOT EXISTS (
        SELECT 1 FROM outfit_image_profile_versions AS profile
          WHERE profile.asset_id = NEW.asset_id AND profile.revision = NEW.profile_revision
            AND profile.definition -> 'planVersions' @> jsonb_build_array(NEW.plan_version)
            AND (NEW.origin <> 'library' OR (profile.confirmed AND profile.reuse_enabled))
      ) THEN
        RAISE EXCEPTION 'daily outfit use does not match its image classification';
      END IF;
      IF TG_OP = 'UPDATE' THEN
        IF (to_jsonb(OLD) - ARRAY['revision', 'asset_id', 'profile_revision', 'content_version',
              'status', 'reason', 'updated_at', 'used_at']) IS DISTINCT FROM
            (to_jsonb(NEW) - ARRAY['revision', 'asset_id', 'profile_revision', 'content_version',
              'status', 'reason', 'updated_at', 'used_at'])
          OR NEW.revision <> OLD.revision + 1 OR NEW.updated_at < OLD.updated_at
          OR (OLD.asset_id IS NOT NULL AND OLD.asset_id IS DISTINCT FROM NEW.asset_id)
          OR (OLD.profile_revision IS NOT NULL AND OLD.profile_revision IS DISTINCT FROM NEW.profile_revision)
          OR (OLD.content_version IS NOT NULL AND OLD.content_version IS DISTINCT FROM NEW.content_version)
          OR (OLD.used_at IS NOT NULL AND OLD.used_at IS DISTINCT FROM NEW.used_at)
          OR OLD.status = 'released'
          OR (OLD.status = 'published' AND NEW.status = 'reserved') THEN
          RAISE EXCEPTION 'daily outfit use identity, revision or transition is invalid';
        END IF;
      END IF;
      RETURN NEW;
    END;
    $$;
    CREATE TRIGGER daily_outfit_uses_protected BEFORE INSERT OR UPDATE OR DELETE ON daily_outfit_uses
      FOR EACH ROW EXECUTE FUNCTION protect_daily_outfit_use();

    -- A legacy asset acquires only an empty classification pointer. No generated label or
    -- historical publication is evidence that its actual garments have been classified.
    INSERT INTO outfit_image_profile_currents (asset_id)
      SELECT asset_id FROM daily_image_assets ON CONFLICT DO NOTHING;

    -- Retain the covers actually present in the delivery projection. Original snapshots,
    -- image identities, active/scheduled pointers and generation jobs are never rewritten.
    WITH published AS (
      SELECT content_version, min(occurred_at) AS used_at
        FROM content_lifecycle_audit_events WHERE to_state = 'published'
        GROUP BY content_version
    )
    INSERT INTO daily_outfit_uses (
      use_id, revision, fortune_date, draft_id, image_slot, asset_id,
      content_version, origin, status, reason, created_at, updated_at, used_at
    )
    SELECT 'outfit-legacy-' || md5(version.content_version || ':' || (slot ->> 'imageSlot') || ':' || asset.asset_id),
      1, version.fortune_date, version.draft_id, slot ->> 'imageSlot', asset.asset_id,
      version.content_version, 'legacy_import',
      CASE WHEN day.scheduled_content_version = version.content_version THEN 'reserved'
           WHEN day.active_content_version = version.content_version THEN 'published'
           ELSE 'released' END,
      '从既有版本与交付投影补录；具体搭配与分类未知', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP,
      published.used_at
      FROM content_versions AS version
      JOIN content_lifecycle_days AS day ON day.fortune_date = version.fortune_date
      JOIN daily_image_sets AS image_set ON image_set.content_version = version.content_version
      CROSS JOIN LATERAL jsonb_array_elements(image_set.slots_json) AS slot
      JOIN daily_image_assets AS asset ON asset.asset_id = slot ->> 'servedCoverAssetId'
      LEFT JOIN published ON published.content_version = version.content_version
      WHERE slot ->> 'imageSlot' IN ('required_primary', 'required_alternative', 'optional')
        AND slot ->> 'deliveryStatus' = 'active'
        AND (day.active_content_version = version.content_version
          OR day.scheduled_content_version = version.content_version OR published.content_version IS NOT NULL)
      ON CONFLICT DO NOTHING;

    INSERT INTO outfit_library_events (
      event_id, resource_kind, resource_id, resource_revision, action, snapshot,
      actor_id, reason, request_id, occurred_at
    )
    SELECT 'outfit-import-' || md5(use_id), 'use', use_id, 1, 'legacy_import', to_jsonb(usage),
      'system-migration', usage.reason, 'migration-outfit-library-v1', usage.created_at
      FROM daily_outfit_uses AS usage WHERE origin = 'legacy_import'
      ON CONFLICT DO NOTHING;
  `);
  for (const table of immutableTables) {
    pgm.sql(`
      CREATE TRIGGER ${table}_append_only BEFORE UPDATE OR DELETE ON ${table}
        FOR EACH ROW EXECUTE FUNCTION reject_content_lifecycle_append_mutation();
      CREATE TRIGGER ${table}_no_truncate BEFORE TRUNCATE ON ${table}
        FOR EACH STATEMENT EXECUTE FUNCTION reject_content_lifecycle_append_mutation();
    `);
  }
  pgm.sql(`
    CREATE TRIGGER daily_outfit_uses_no_truncate BEFORE TRUNCATE ON daily_outfit_uses
      FOR EACH STATEMENT EXECUTE FUNCTION reject_content_lifecycle_append_mutation();
  `);
}

export function down(pgm: MigrationBuilder): void {
  pgm.sql(`
    DO $migration$
    BEGIN
      IF EXISTS (SELECT 1 FROM outfit_templates)
        OR EXISTS (SELECT 1 FROM outfit_image_profile_versions)
        OR EXISTS (SELECT 1 FROM outfit_library_idempotency)
        OR EXISTS (SELECT 1 FROM daily_outfit_uses WHERE origin <> 'legacy_import' OR revision <> 1)
        OR EXISTS (SELECT 1 FROM outfit_library_events WHERE action <> 'legacy_import') THEN
        RAISE EXCEPTION USING ERRCODE = '55000',
          MESSAGE = 'Cannot roll back outfit library while authored data or usage evidence exists',
          HINT = 'Preserve immutable library history and roll forward, or restore a verified backup.';
      END IF;
    END
    $migration$;

    DROP TABLE outfit_library_idempotency;
    DROP TABLE outfit_library_events;
    DROP TRIGGER daily_content_image_jobs_outfit_binding ON daily_content_image_jobs;
    DROP TRIGGER day_correction_image_jobs_outfit_binding ON day_correction_image_jobs;
    ALTER TABLE daily_content_image_jobs DROP COLUMN outfit_use_id;
    ALTER TABLE day_correction_image_jobs DROP COLUMN outfit_use_id;
    DROP FUNCTION protect_outfit_image_job_binding();
    DROP TABLE daily_outfit_uses;
    DROP TABLE outfit_image_profile_currents;
    DROP TABLE outfit_image_profile_versions;
    DROP TABLE outfit_plans;
    ALTER TABLE outfit_templates DROP CONSTRAINT outfit_templates_selected_version_fkey;
    DROP TABLE outfit_template_versions;
    DROP TABLE outfit_templates;
    DROP FUNCTION protect_outfit_template_working_copy();
    DROP FUNCTION validate_outfit_image_profile();
    DROP FUNCTION protect_outfit_image_profile_current();
    DROP FUNCTION protect_daily_outfit_use();
  `);
}
