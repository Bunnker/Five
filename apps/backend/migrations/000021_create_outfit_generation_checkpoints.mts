import type { MigrationBuilder } from "node-pg-migrate";

export function up(pgm: MigrationBuilder): void {
  pgm.sql(`
    CREATE TABLE outfit_generation_checkpoints (
      use_id varchar(80) PRIMARY KEY REFERENCES daily_outfit_uses(use_id),
      job_id varchar(80) NOT NULL UNIQUE,
      prompt text NOT NULL CHECK (length(btrim(prompt)) BETWEEN 1 AND 12000),
      state varchar(16) NOT NULL CHECK (state IN ('started','ready','stored','unknown')),
      started_at timestamptz NOT NULL,
      generated_at timestamptz,
      image_bytes bytea,
      sha256 char(64),
      declared_model varchar(128),
      reproduction_reference varchar(500),
      asset_id varchar(80) REFERENCES daily_image_assets(asset_id),
      CHECK (image_bytes IS NULL OR octet_length(image_bytes) BETWEEN 1 AND 20971520),
      CHECK (sha256 IS NULL OR sha256 ~ '^[0-9a-f]{64}$'),
      CHECK (
        (state IN ('started','unknown') AND image_bytes IS NULL AND generated_at IS NULL
          AND sha256 IS NULL AND declared_model IS NULL AND reproduction_reference IS NULL AND asset_id IS NULL)
        OR (state IN ('ready','stored') AND generated_at IS NOT NULL AND sha256 IS NOT NULL
          AND declared_model IS NOT NULL AND reproduction_reference IS NOT NULL
          AND length(btrim(declared_model)) > 0 AND length(btrim(reproduction_reference)) > 0
          AND ((state='ready' AND image_bytes IS NOT NULL AND asset_id IS NULL)
            OR (state='stored' AND image_bytes IS NULL AND asset_id IS NOT NULL)))
      )
    );
    CREATE FUNCTION guard_outfit_generation_checkpoint() RETURNS trigger LANGUAGE plpgsql AS $$
    BEGIN
      IF TG_OP IN ('DELETE','TRUNCATE') THEN
        RAISE EXCEPTION 'outfit generation evidence cannot be deleted';
      END IF;
      IF TG_OP='INSERT' AND NEW.state<>'started' THEN
        RAISE EXCEPTION 'generation checkpoint must start before the external call';
      END IF;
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
        OR NOT (EXISTS (SELECT 1 FROM day_correction_image_jobs WHERE job_id=NEW.job_id AND outfit_use_id=NEW.use_id)
          OR EXISTS (SELECT 1 FROM daily_content_image_jobs WHERE job_id=NEW.job_id AND outfit_use_id=NEW.use_id)) THEN
        RAISE EXCEPTION 'generation checkpoint does not belong to its reserved plan';
      END IF;
      IF NEW.state='stored' AND NOT EXISTS (SELECT 1 FROM daily_image_assets asset
        JOIN draft_image_candidates candidate ON candidate.asset_id=asset.asset_id
        JOIN daily_outfit_uses usage ON usage.use_id=NEW.use_id
          AND usage.draft_id=candidate.draft_id AND usage.image_slot=candidate.image_slot
          AND usage.fortune_date=candidate.fortune_date
        WHERE asset.asset_id=NEW.asset_id AND asset.sha256=NEW.sha256) THEN
        RAISE EXCEPTION 'stored asset does not match generated result or target draft';
      END IF;
      RETURN NEW;
    END $$;
    CREATE TRIGGER outfit_generation_checkpoint_guard BEFORE INSERT OR UPDATE OR DELETE
      ON outfit_generation_checkpoints FOR EACH ROW EXECUTE FUNCTION guard_outfit_generation_checkpoint();
    CREATE TRIGGER outfit_generation_checkpoint_truncate_guard BEFORE TRUNCATE
      ON outfit_generation_checkpoints FOR EACH STATEMENT EXECUTE FUNCTION guard_outfit_generation_checkpoint();
  `);
}

export function down(pgm: MigrationBuilder): void {
  pgm.sql(`DO $$ BEGIN
    IF EXISTS (SELECT 1 FROM outfit_generation_checkpoints) THEN
      RAISE EXCEPTION 'Cannot roll back recorded outfit generation evidence';
    END IF;
  END $$;
  DROP TABLE outfit_generation_checkpoints;
  DROP FUNCTION guard_outfit_generation_checkpoint();`);
}
