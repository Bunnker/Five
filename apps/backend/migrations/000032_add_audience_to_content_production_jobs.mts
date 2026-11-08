import type { MigrationBuilder } from "node-pg-migrate";

/**
 * Give automatic image jobs and their current pointers the same audience
 * identity already used by draft image candidates. Legacy rows remain in the
 * single `legacy` channel so existing production data keeps its meaning.
 */
export function up(pgm: MigrationBuilder): void {
  pgm.sql(`
    ALTER TABLE daily_content_image_jobs
      ADD COLUMN audience_code varchar(32) NOT NULL DEFAULT 'legacy',
      ADD CONSTRAINT daily_content_image_jobs_audience_check CHECK (
        audience_code IN ('legacy', 'adult_women', 'adult_men', 'adult_unisex', 'adult_general')
      );

    ALTER TABLE daily_content_image_slot_currents
      DROP CONSTRAINT daily_content_image_slot_currents_job_fk;

    ALTER TABLE daily_content_image_jobs
      DROP CONSTRAINT IF EXISTS daily_content_image_jobs_fortune_date_image_slot_prompt_ver_key,
      DROP CONSTRAINT daily_content_image_jobs_generation_unique,
      DROP CONSTRAINT daily_content_image_jobs_current_identity_unique,
      ADD CONSTRAINT daily_content_image_jobs_prompt_unique UNIQUE (
        fortune_date, audience_code, image_slot, prompt_version
      ),
      ADD CONSTRAINT daily_content_image_jobs_generation_unique UNIQUE (
        fortune_date, audience_code, image_slot, generation_revision
      ),
      ADD CONSTRAINT daily_content_image_jobs_current_identity_unique UNIQUE (
        job_id, fortune_date, audience_code, image_slot, generation_revision
      );

    ALTER TABLE daily_content_image_slot_currents
      ADD COLUMN audience_code varchar(32) NOT NULL DEFAULT 'legacy',
      ADD CONSTRAINT daily_content_image_slot_currents_audience_check CHECK (
        audience_code IN ('legacy', 'adult_women', 'adult_men', 'adult_unisex', 'adult_general')
      );

    ALTER TABLE daily_content_image_slot_currents
      DROP CONSTRAINT daily_content_image_slot_currents_pkey;

    ALTER TABLE daily_content_image_slot_currents
      ADD CONSTRAINT daily_content_image_slot_currents_pkey
        PRIMARY KEY (fortune_date, audience_code, image_slot),
      ADD CONSTRAINT daily_content_image_slot_currents_job_fk FOREIGN KEY (
        current_job_id, fortune_date, audience_code, image_slot, generation_revision
      ) REFERENCES daily_content_image_jobs(
        job_id, fortune_date, audience_code, image_slot, generation_revision
      );

    CREATE INDEX daily_content_image_jobs_audience_pending_idx
      ON daily_content_image_jobs (available_at, fortune_date, audience_code, image_slot)
      WHERE status IN ('queued', 'retryable');
    CREATE INDEX daily_content_image_slot_currents_audience_job_idx
      ON daily_content_image_slot_currents (current_job_id)
      WHERE current_job_id IS NOT NULL;
  `);
}

export function down(pgm: MigrationBuilder): void {
  pgm.sql(`
    DO $$ BEGIN
      IF EXISTS (
        SELECT 1 FROM daily_content_image_slot_currents
        GROUP BY fortune_date, image_slot
        HAVING count(*) > 1
      ) THEN
        RAISE EXCEPTION 'cannot remove audience production pointers while channels remain distinct';
      END IF;
      IF EXISTS (
        SELECT 1 FROM daily_content_image_jobs
        GROUP BY fortune_date, image_slot, generation_revision
        HAVING count(*) > 1
      ) THEN
        RAISE EXCEPTION 'cannot remove audience production jobs while channel generations remain distinct';
      END IF;
      IF EXISTS (
        SELECT 1 FROM daily_content_image_jobs
        GROUP BY fortune_date, image_slot, prompt_version
        HAVING count(*) > 1
      ) THEN
        RAISE EXCEPTION 'cannot remove audience production prompt identities while channels remain distinct';
      END IF;
    END $$;

    DROP INDEX IF EXISTS daily_content_image_slot_currents_audience_job_idx;
    DROP INDEX IF EXISTS daily_content_image_jobs_audience_pending_idx;

    ALTER TABLE daily_content_image_slot_currents
      DROP CONSTRAINT daily_content_image_slot_currents_job_fk,
      DROP CONSTRAINT daily_content_image_slot_currents_pkey,
      DROP CONSTRAINT daily_content_image_slot_currents_audience_check,
      DROP COLUMN audience_code;
    ALTER TABLE daily_content_image_slot_currents
      ADD CONSTRAINT daily_content_image_slot_currents_pkey PRIMARY KEY (fortune_date, image_slot),
      ADD CONSTRAINT daily_content_image_slot_currents_job_fk FOREIGN KEY (
        current_job_id, fortune_date, image_slot, generation_revision
      ) REFERENCES daily_content_image_jobs(
        job_id, fortune_date, image_slot, generation_revision
      );

    ALTER TABLE daily_content_image_jobs
      DROP CONSTRAINT daily_content_image_jobs_prompt_unique,
      DROP CONSTRAINT daily_content_image_jobs_generation_unique,
      DROP CONSTRAINT daily_content_image_jobs_current_identity_unique,
      DROP CONSTRAINT daily_content_image_jobs_audience_check,
      DROP COLUMN audience_code;
    ALTER TABLE daily_content_image_jobs
      ADD CONSTRAINT daily_content_image_jobs_fortune_date_image_slot_prompt_ver_key
        UNIQUE (fortune_date, image_slot, prompt_version),
      ADD CONSTRAINT daily_content_image_jobs_generation_unique
        UNIQUE (fortune_date, image_slot, generation_revision),
      ADD CONSTRAINT daily_content_image_jobs_current_identity_unique
        UNIQUE (job_id, fortune_date, image_slot, generation_revision);
  `);
}
