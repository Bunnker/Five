import type { MigrationBuilder } from "node-pg-migrate";

export function up(pgm: MigrationBuilder): void {
  pgm.sql(`ALTER TABLE daily_content_productions ADD COLUMN image_preparation_mode varchar(32) NOT NULL DEFAULT 'automatic_generation'
    CHECK (image_preparation_mode IN ('automatic_generation','library_reuse'));`);
}

export function down(pgm: MigrationBuilder): void {
  pgm.sql(`DO $$ BEGIN IF EXISTS (SELECT 1 FROM daily_content_productions WHERE image_preparation_mode='library_reuse') THEN
    RAISE EXCEPTION 'cannot discard library production provenance'; END IF; END $$;
    ALTER TABLE daily_content_productions DROP COLUMN image_preparation_mode;`);
}
