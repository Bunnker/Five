import type { MigrationBuilder } from "node-pg-migrate";

function bindingGuard(audienceAware: boolean): string {
  return `CREATE OR REPLACE FUNCTION protect_outfit_image_job_binding() RETURNS trigger
    LANGUAGE plpgsql AS $$
    DECLARE owner_draft varchar(80);
    BEGIN
      IF TG_OP = 'UPDATE' AND OLD.outfit_use_id IS NOT NULL THEN
        IF OLD.outfit_use_id IS DISTINCT FROM NEW.outfit_use_id
          OR OLD.fortune_date IS DISTINCT FROM NEW.fortune_date
          OR OLD.image_slot IS DISTINCT FROM NEW.image_slot
          ${audienceAware ? "OR OLD.audience_code IS DISTINCT FROM NEW.audience_code" : ""}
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
        SELECT draft_id INTO owner_draft FROM daily_content_productions WHERE fortune_date = NEW.fortune_date;
      ELSE
        owner_draft := NEW.draft_id;
      END IF;
      IF NOT EXISTS (
        SELECT 1 FROM daily_outfit_uses usage
        ${audienceAware ? "JOIN outfit_plans plan ON plan.plan_version=usage.plan_version" : ""}
        WHERE usage.use_id = NEW.outfit_use_id
          AND usage.draft_id = owner_draft AND usage.fortune_date = NEW.fortune_date
          AND usage.image_slot = NEW.image_slot AND usage.origin = 'generated'
          AND usage.plan_version IS NOT NULL AND usage.status = 'reserved'
          ${audienceAware ? "AND usage.audience_code=NEW.audience_code AND (usage.audience_code='legacy' OR plan.definition #>> '{audience,code}'=usage.audience_code)" : ""}
      ) THEN
        RAISE EXCEPTION 'outfit image job does not belong to its reserved plan';
      END IF;
      RETURN NEW;
    END; $$;`;
}

function checkpointGuard(audienceAware: boolean): string {
  return `CREATE OR REPLACE FUNCTION guard_outfit_generation_checkpoint() RETURNS trigger LANGUAGE plpgsql AS $$
    BEGIN
      IF TG_OP IN ('DELETE','TRUNCATE') THEN RAISE EXCEPTION 'outfit generation evidence cannot be deleted'; END IF;
      IF TG_OP='INSERT' AND NEW.state<>'started' THEN RAISE EXCEPTION 'generation checkpoint must start before the external call'; END IF;
      IF TG_OP='UPDATE' THEN
        IF NEW.use_id IS DISTINCT FROM OLD.use_id OR NEW.job_id IS DISTINCT FROM OLD.job_id
          OR NEW.prompt IS DISTINCT FROM OLD.prompt OR NEW.started_at IS DISTINCT FROM OLD.started_at THEN
          RAISE EXCEPTION 'outfit generation identity is immutable';
        END IF;
        IF NOT ((OLD.state='started' AND NEW.state IN ('unknown','ready'))
          OR (OLD.state='unknown' AND NEW.state='ready') OR (OLD.state='ready' AND NEW.state='stored')) THEN
          RAISE EXCEPTION 'invalid outfit generation checkpoint transition';
        END IF;
        IF OLD.state='ready' AND (NEW.sha256 IS DISTINCT FROM OLD.sha256
          OR NEW.generated_at IS DISTINCT FROM OLD.generated_at
          OR NEW.declared_model IS DISTINCT FROM OLD.declared_model
          OR NEW.reproduction_reference IS DISTINCT FROM OLD.reproduction_reference) THEN
          RAISE EXCEPTION 'generated result metadata is immutable';
        END IF;
      END IF;
      IF NOT EXISTS (SELECT 1 FROM daily_outfit_uses WHERE use_id=NEW.use_id AND origin='generated')
        OR NOT (EXISTS (SELECT 1 FROM day_correction_image_jobs job
          ${audienceAware ? "JOIN daily_outfit_uses usage ON usage.use_id=job.outfit_use_id AND usage.audience_code=job.audience_code" : ""}
          WHERE job.job_id=NEW.job_id AND job.outfit_use_id=NEW.use_id)
          OR EXISTS (SELECT 1 FROM daily_content_image_jobs job
            ${audienceAware ? "JOIN daily_outfit_uses usage ON usage.use_id=job.outfit_use_id AND usage.audience_code=job.audience_code" : ""}
            WHERE job.job_id=NEW.job_id AND job.outfit_use_id=NEW.use_id)) THEN
        RAISE EXCEPTION 'generation checkpoint does not belong to its reserved plan';
      END IF;
      IF NEW.state='stored' AND NOT EXISTS (SELECT 1 FROM daily_image_assets asset
        JOIN draft_image_candidates candidate ON candidate.asset_id=asset.asset_id
        JOIN daily_outfit_uses usage ON usage.use_id=NEW.use_id
          AND usage.draft_id=candidate.draft_id AND usage.image_slot=candidate.image_slot
          AND usage.fortune_date=candidate.fortune_date
          ${audienceAware ? "AND usage.audience_code=candidate.audience_code" : ""}
        WHERE asset.asset_id=NEW.asset_id AND asset.sha256=NEW.sha256) THEN
        RAISE EXCEPTION 'stored asset does not match generated result or target draft';
      END IF;
      RETURN NEW;
    END; $$;`;
}

export function up(pgm: MigrationBuilder): void {
  pgm.sql(`
    ALTER TABLE day_correction_image_jobs
      ADD COLUMN audience_code varchar(32) NOT NULL DEFAULT 'legacy',
      ADD CONSTRAINT day_correction_image_jobs_audience_check CHECK (
        audience_code IN ('legacy','adult_women','adult_men','adult_unisex','adult_general')
      );
    ALTER TABLE day_correction_image_slot_currents
      ADD COLUMN audience_code varchar(32) NOT NULL DEFAULT 'legacy',
      ADD CONSTRAINT day_correction_image_slot_currents_audience_check CHECK (
        audience_code IN ('legacy','adult_women','adult_men','adult_unisex','adult_general')
      ),
      DROP CONSTRAINT day_correction_image_slot_currents_job_fk,
      DROP CONSTRAINT day_correction_image_slot_currents_pkey;
    ALTER TABLE day_correction_image_jobs
      DROP CONSTRAINT day_correction_image_jobs_generation_unique,
      DROP CONSTRAINT day_correction_image_jobs_current_identity_unique,
      DROP CONSTRAINT day_correction_image_jobs_candidate_fk,
      ADD CONSTRAINT day_correction_image_jobs_generation_unique UNIQUE (
        correction_id,image_slot,audience_code,generation_revision
      ),
      ADD CONSTRAINT day_correction_image_jobs_current_identity_unique UNIQUE (
        job_id,correction_id,draft_id,fortune_date,image_slot,audience_code,generation_revision
      );
    ALTER TABLE draft_image_candidates ADD CONSTRAINT draft_image_candidates_slot_audience_identity_unique
      UNIQUE(draft_id,asset_id,image_slot,audience_code);
    ALTER TABLE day_correction_image_jobs ADD CONSTRAINT day_correction_image_jobs_candidate_fk
      FOREIGN KEY(draft_id,completed_asset_id,image_slot,audience_code)
      REFERENCES draft_image_candidates(draft_id,asset_id,image_slot,audience_code);
    ALTER TABLE day_correction_image_slot_currents
      ADD CONSTRAINT day_correction_image_slot_currents_pkey PRIMARY KEY(correction_id,image_slot,audience_code),
      ADD CONSTRAINT day_correction_image_slot_currents_job_fk
        FOREIGN KEY(current_job_id,correction_id,draft_id,fortune_date,image_slot,audience_code,generation_revision)
        REFERENCES day_correction_image_jobs(job_id,correction_id,draft_id,fortune_date,image_slot,audience_code,generation_revision);
    ${bindingGuard(true)}
    ${checkpointGuard(true)}
  `);
}

export function down(pgm: MigrationBuilder): void {
  pgm.sql(`
    DO $$ BEGIN
      IF EXISTS(SELECT 1 FROM day_correction_image_jobs WHERE audience_code<>'legacy')
        OR EXISTS(SELECT 1 FROM day_correction_image_slot_currents WHERE audience_code<>'legacy') THEN
        RAISE EXCEPTION 'cannot remove correction image audience while channel history exists';
      END IF;
    END $$;
    ${bindingGuard(false)}
    ${checkpointGuard(false)}
    ALTER TABLE day_correction_image_slot_currents
      DROP CONSTRAINT day_correction_image_slot_currents_job_fk,
      DROP CONSTRAINT day_correction_image_slot_currents_pkey,
      DROP CONSTRAINT day_correction_image_slot_currents_audience_check,
      DROP COLUMN audience_code;
    ALTER TABLE day_correction_image_jobs
      DROP CONSTRAINT day_correction_image_jobs_generation_unique,
      DROP CONSTRAINT day_correction_image_jobs_current_identity_unique,
      DROP CONSTRAINT day_correction_image_jobs_candidate_fk,
      DROP CONSTRAINT day_correction_image_jobs_audience_check,
      DROP COLUMN audience_code,
      ADD CONSTRAINT day_correction_image_jobs_generation_unique UNIQUE(correction_id,image_slot,generation_revision),
      ADD CONSTRAINT day_correction_image_jobs_current_identity_unique UNIQUE(job_id,correction_id,draft_id,fortune_date,image_slot,generation_revision),
      ADD CONSTRAINT day_correction_image_jobs_candidate_fk FOREIGN KEY(draft_id,completed_asset_id,image_slot)
        REFERENCES draft_image_candidates(draft_id,asset_id,image_slot);
    ALTER TABLE draft_image_candidates DROP CONSTRAINT draft_image_candidates_slot_audience_identity_unique;
    ALTER TABLE day_correction_image_slot_currents
      ADD CONSTRAINT day_correction_image_slot_currents_pkey PRIMARY KEY(correction_id,image_slot),
      ADD CONSTRAINT day_correction_image_slot_currents_job_fk
        FOREIGN KEY(current_job_id,correction_id,draft_id,fortune_date,image_slot,generation_revision)
        REFERENCES day_correction_image_jobs(job_id,correction_id,draft_id,fortune_date,image_slot,generation_revision);
  `);
}
