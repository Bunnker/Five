import type { MigrationBuilder } from "node-pg-migrate";

export function up(pgm: MigrationBuilder): void {
  pgm.sql(`ALTER TABLE poster_jobs ADD COLUMN audience varchar(8)
    CHECK (audience IN ('women','men'));
    ALTER TABLE poster_jobs ADD COLUMN delivery_identity varchar(64);
    DROP INDEX poster_jobs_reusable_intent_uq;
    CREATE UNIQUE INDEX poster_jobs_reusable_intent_uq
      ON poster_jobs (source_content_version,poster_template_version,channel_id,COALESCE(audience,'legacy'))
      WHERE status IN ('processing','ready');`);
}

export function down(pgm: MigrationBuilder): void {
  pgm.sql(`DO $$ BEGIN IF EXISTS(SELECT 1 FROM poster_jobs WHERE audience IS NOT NULL OR delivery_identity IS NOT NULL) THEN
    RAISE EXCEPTION 'cannot discard poster channel identity'; END IF; END $$;
    DROP INDEX poster_jobs_reusable_intent_uq;
    ALTER TABLE poster_jobs DROP COLUMN audience;
    ALTER TABLE poster_jobs DROP COLUMN delivery_identity;
    CREATE UNIQUE INDEX poster_jobs_reusable_intent_uq
      ON poster_jobs (source_content_version,poster_template_version,channel_id)
      WHERE status IN ('processing','ready');`);
}
