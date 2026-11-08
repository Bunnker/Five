import type { MigrationBuilder } from "node-pg-migrate";

/** Preserve legacy reservations while giving each channel its own slot identity. */
export function up(pgm: MigrationBuilder): void {
  pgm.sql(`
    ALTER TABLE daily_outfit_uses
      ADD COLUMN audience_code varchar(32) NOT NULL DEFAULT 'legacy',
      ADD CONSTRAINT daily_outfit_uses_audience_check CHECK (
        audience_code IN ('legacy', 'adult_women', 'adult_men', 'adult_unisex', 'adult_general')
      );
    DROP INDEX daily_outfit_uses_open_slot_idx;
    CREATE UNIQUE INDEX daily_outfit_uses_open_slot_idx
      ON daily_outfit_uses (draft_id, audience_code, image_slot)
      WHERE status IN ('reserved', 'published', 'replacement_required');
  `);
}

export function down(pgm: MigrationBuilder): void {
  pgm.sql(`
    DO $$ BEGIN
      IF EXISTS (SELECT 1 FROM daily_outfit_uses WHERE audience_code <> 'legacy') THEN
        RAISE EXCEPTION 'cannot remove outfit audience while channel history exists';
      END IF;
    END $$;
    DROP INDEX daily_outfit_uses_open_slot_idx;
    CREATE UNIQUE INDEX daily_outfit_uses_open_slot_idx
      ON daily_outfit_uses (draft_id, image_slot)
      WHERE status IN ('reserved', 'published', 'replacement_required');
    ALTER TABLE daily_outfit_uses
      DROP CONSTRAINT daily_outfit_uses_audience_check,
      DROP COLUMN audience_code;
  `);
}
