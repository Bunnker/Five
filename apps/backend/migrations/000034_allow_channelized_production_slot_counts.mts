import type { MigrationBuilder } from "node-pg-migrate";

/** Allow one three-slot production group per audience channel (up to six slots). */
export function up(pgm: MigrationBuilder): void {
  pgm.sql(`
    ALTER TABLE daily_content_productions
      DROP CONSTRAINT daily_content_productions_slot_count_check,
      ADD CONSTRAINT daily_content_productions_slot_count_check CHECK (
        completed_image_slots BETWEEN 0 AND 6
        AND pending_image_slots BETWEEN 0 AND 6
        AND completed_image_slots + pending_image_slots <= 6
      );
  `);
}

export function down(pgm: MigrationBuilder): void {
  pgm.sql(`
    DO $$ BEGIN
      IF EXISTS (
        SELECT 1
          FROM daily_content_productions
         WHERE completed_image_slots > 3
            OR pending_image_slots > 3
            OR completed_image_slots + pending_image_slots > 3
      ) THEN
        RAISE EXCEPTION 'cannot restore three-slot production counts while channelized production exists';
      END IF;
    END $$;

    ALTER TABLE daily_content_productions
      DROP CONSTRAINT daily_content_productions_slot_count_check,
      ADD CONSTRAINT daily_content_productions_slot_count_check CHECK (
        completed_image_slots BETWEEN 0 AND 3
        AND pending_image_slots BETWEEN 0 AND 3
        AND completed_image_slots + pending_image_slots <= 3
      );
  `);
}
