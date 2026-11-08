import type { MigrationBuilder } from "node-pg-migrate";

export function up(pgm: MigrationBuilder): void {
  pgm.sql(`ALTER TABLE daily_outfit_uses
    DROP CONSTRAINT daily_outfit_uses_origin_check,
    DROP CONSTRAINT daily_outfit_uses_check2,
    DROP CONSTRAINT daily_outfit_uses_check4,
    ADD CONSTRAINT daily_outfit_uses_origin_check CHECK(origin IN ('library','generated','legacy_import','legacy_content')),
    ADD CONSTRAINT daily_outfit_uses_check2 CHECK(origin IN ('legacy_import','legacy_content') OR plan_version IS NOT NULL),
    ADD CONSTRAINT daily_outfit_uses_check4 CHECK(origin NOT IN ('legacy_import','legacy_content') OR (
      asset_id IS NOT NULL AND content_version IS NOT NULL AND plan_version IS NULL AND profile_revision IS NULL));`);
}

export function down(pgm: MigrationBuilder): void {
  pgm.sql(`DO $$ BEGIN
    IF EXISTS(SELECT 1 FROM daily_outfit_uses WHERE origin='legacy_content') THEN
      RAISE EXCEPTION 'Cannot roll back recorded legacy content outfit uses';
    END IF;
  END $$;
  ALTER TABLE daily_outfit_uses
    DROP CONSTRAINT daily_outfit_uses_origin_check,
    DROP CONSTRAINT daily_outfit_uses_check2,
    DROP CONSTRAINT daily_outfit_uses_check4,
    ADD CONSTRAINT daily_outfit_uses_origin_check CHECK(origin IN ('library','generated','legacy_import')),
    ADD CONSTRAINT daily_outfit_uses_check2 CHECK(origin='legacy_import' OR plan_version IS NOT NULL),
    ADD CONSTRAINT daily_outfit_uses_check4 CHECK(origin<>'legacy_import' OR (
      asset_id IS NOT NULL AND content_version IS NOT NULL AND plan_version IS NULL AND profile_revision IS NULL));`);
}
