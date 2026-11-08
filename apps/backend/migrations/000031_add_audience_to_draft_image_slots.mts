import type { MigrationBuilder } from "node-pg-migrate";

/**
 * Give draft image candidates and selections a stable channel identity while
 * preserving every pre-channel row as the legacy single-channel value.
 *
 * The existing candidate identity constraint remains in place for backward
 * compatibility with day-correction foreign keys. Selection identity is
 * widened because the same image slot can now be selected once per channel.
 */
export function up(pgm: MigrationBuilder): void {
  pgm.sql(`
    ALTER TABLE draft_image_candidates
      ADD COLUMN audience_code varchar(32) NOT NULL DEFAULT 'legacy',
      ADD CONSTRAINT draft_image_candidates_audience_check CHECK (
        audience_code IN ('legacy', 'adult_women', 'adult_men', 'adult_unisex', 'adult_general')
      );

    ALTER TABLE draft_image_slot_selections
      ADD COLUMN audience_code varchar(32) NOT NULL DEFAULT 'legacy',
      ADD CONSTRAINT draft_image_slot_selections_audience_check CHECK (
        audience_code IN ('legacy', 'adult_women', 'adult_men', 'adult_unisex', 'adult_general')
      );

    ALTER TABLE draft_image_slot_selections
      DROP CONSTRAINT draft_image_slot_selections_pkey;
    ALTER TABLE draft_image_slot_selections
      ADD CONSTRAINT draft_image_slot_selections_pkey
      PRIMARY KEY (draft_id, image_slot, audience_code);

    CREATE INDEX draft_image_candidates_draft_slot_audience_uploaded_idx
      ON draft_image_candidates (draft_id, image_slot, audience_code, uploaded_at, asset_id);
    CREATE INDEX draft_image_slot_selections_asset_audience_idx
      ON draft_image_slot_selections (draft_id, asset_id, image_slot, audience_code);
  `);
}

export function down(pgm: MigrationBuilder): void {
  pgm.sql(`
    DO $$ BEGIN
      IF EXISTS (
        SELECT 1
          FROM draft_image_slot_selections
         GROUP BY draft_id, image_slot
        HAVING count(*) > 1
      ) THEN
        RAISE EXCEPTION 'cannot remove audience selections while channels have distinct choices';
      END IF;
    END $$;

    DROP INDEX IF EXISTS draft_image_slot_selections_asset_audience_idx;
    DROP INDEX IF EXISTS draft_image_candidates_draft_slot_audience_uploaded_idx;

    ALTER TABLE draft_image_slot_selections
      DROP CONSTRAINT draft_image_slot_selections_pkey;
    ALTER TABLE draft_image_slot_selections
      ADD CONSTRAINT draft_image_slot_selections_pkey PRIMARY KEY (draft_id, image_slot);

    ALTER TABLE draft_image_slot_selections
      DROP CONSTRAINT IF EXISTS draft_image_slot_selections_audience_check,
      DROP COLUMN IF EXISTS audience_code;
    ALTER TABLE draft_image_candidates
      DROP CONSTRAINT IF EXISTS draft_image_candidates_audience_check,
      DROP COLUMN IF EXISTS audience_code;
  `);
}
