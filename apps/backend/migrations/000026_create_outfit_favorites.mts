import type { MigrationBuilder } from "node-pg-migrate";
export function up(pgm: MigrationBuilder): void {
  pgm.sql(`CREATE TABLE outfit_favorites (
    user_id uuid NOT NULL REFERENCES wechat_users(user_id) ON DELETE CASCADE,
    fortune_date date NOT NULL,
    look_id text NOT NULL CHECK(length(look_id) BETWEEN 1 AND 128),
    content_version text NOT NULL CHECK(length(content_version) BETWEEN 1 AND 128),
    saved_at timestamptz NOT NULL,
    PRIMARY KEY(user_id, fortune_date, look_id)
  ); CREATE INDEX outfit_favorites_order ON outfit_favorites(user_id, saved_at DESC, fortune_date, look_id);`);
}
export function down(pgm: MigrationBuilder): void {
  pgm.sql(`LOCK TABLE outfit_favorites IN ACCESS EXCLUSIVE MODE;
    DO $$ BEGIN IF EXISTS(SELECT 1 FROM outfit_favorites) THEN
      RAISE EXCEPTION 'Favorite records must be preserved; repair forward';
    END IF; END $$;
    DROP TABLE outfit_favorites;`);
}
