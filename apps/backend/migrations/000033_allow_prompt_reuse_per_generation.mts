import type { MigrationBuilder } from "node-pg-migrate";

/**
 * A manual retry creates a new generation revision but intentionally reuses the
 * stable prompt version. Keep prompt identity unique per generation so retries
 * do not collide with the historical failed job in the same channel/slot.
 */
export function up(pgm: MigrationBuilder): void {
  pgm.sql(`
    ALTER TABLE daily_content_image_jobs
      DROP CONSTRAINT daily_content_image_jobs_prompt_unique,
      ADD CONSTRAINT daily_content_image_jobs_prompt_unique UNIQUE (
        fortune_date, audience_code, image_slot, prompt_version, generation_revision
      );
  `);
}

export function down(pgm: MigrationBuilder): void {
  pgm.sql(`
    DO $$ BEGIN
      IF EXISTS (
        SELECT 1
          FROM daily_content_image_jobs
         GROUP BY fortune_date, audience_code, image_slot, prompt_version
        HAVING count(*) > 1
      ) THEN
        RAISE EXCEPTION 'cannot restore prompt uniqueness while generations reuse a prompt version';
      END IF;
    END $$;

    ALTER TABLE daily_content_image_jobs
      DROP CONSTRAINT daily_content_image_jobs_prompt_unique,
      ADD CONSTRAINT daily_content_image_jobs_prompt_unique UNIQUE (
        fortune_date, audience_code, image_slot, prompt_version
      );
  `);
}
