import type { MigrationBuilder } from "node-pg-migrate";

export function up(pgm: MigrationBuilder): void {
  pgm.sql(`
    ALTER TABLE day_correction_image_jobs ADD COLUMN outfit_selection_snapshot jsonb;
    CREATE FUNCTION guard_outfit_generation_selection() RETURNS trigger LANGUAGE plpgsql AS $$
    BEGIN
      IF TG_OP='INSERT' AND NEW.outfit_use_id IS NOT NULL
        AND (jsonb_typeof(NEW.outfit_selection_snapshot)='object') IS NOT TRUE THEN
        RAISE EXCEPTION 'outfit generation requires its original slot snapshot';
      END IF;
      IF TG_OP='UPDATE' AND NEW.outfit_selection_snapshot IS DISTINCT FROM OLD.outfit_selection_snapshot THEN
        RAISE EXCEPTION 'outfit generation selection snapshot is immutable';
      END IF;
      RETURN NEW;
    END $$;
    CREATE TRIGGER outfit_generation_selection_guard BEFORE INSERT OR UPDATE ON day_correction_image_jobs
      FOR EACH ROW EXECUTE FUNCTION guard_outfit_generation_selection();
    ALTER TABLE draft_image_slot_selections DROP CONSTRAINT draft_image_slot_selections_source_check,
      ADD CONSTRAINT draft_image_slot_selections_source_check CHECK (
        selection_source IN ('automatic_generation','manual_upload','manual_selection','migration_unique',
          'correction_library','version_copy','correction_draft_copy','outfit_generation')
        AND (selection_source='automatic_generation')=(source_job_id IS NOT NULL));
  `);
}

export function down(pgm: MigrationBuilder): void {
  pgm.sql(`DO $$ BEGIN
    IF EXISTS(SELECT 1 FROM day_correction_image_jobs WHERE outfit_selection_snapshot IS NOT NULL)
      OR EXISTS(SELECT 1 FROM draft_image_slot_selections WHERE selection_source='outfit_generation') THEN
      RAISE EXCEPTION 'Cannot roll back used outfit generation selections';
    END IF;
  END $$;
  DROP TRIGGER outfit_generation_selection_guard ON day_correction_image_jobs;
  DROP FUNCTION guard_outfit_generation_selection();
  ALTER TABLE day_correction_image_jobs DROP COLUMN outfit_selection_snapshot;
  ALTER TABLE draft_image_slot_selections DROP CONSTRAINT draft_image_slot_selections_source_check,
    ADD CONSTRAINT draft_image_slot_selections_source_check CHECK (
      selection_source IN ('automatic_generation','manual_upload','manual_selection','migration_unique',
        'correction_library','version_copy','correction_draft_copy')
      AND (selection_source='automatic_generation')=(source_job_id IS NOT NULL));`);
}
