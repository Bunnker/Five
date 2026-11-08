import type { MigrationBuilder } from "node-pg-migrate";

export function up(pgm: MigrationBuilder): void {
  pgm.sql(`
    CREATE TABLE user_points (
      user_id uuid PRIMARY KEY REFERENCES wechat_users(user_id) ON DELETE CASCADE,
      balance integer NOT NULL DEFAULT 0 CHECK(balance >= 0),
      updated_at timestamptz NOT NULL
    );
    CREATE TABLE user_point_events (
      event_id uuid PRIMARY KEY,
      user_id uuid NOT NULL REFERENCES wechat_users(user_id) ON DELETE CASCADE,
      event_key varchar(128) NOT NULL,
      kind text NOT NULL CHECK(kind IN ('add_to_mini_program','share_friend','share_timeline')),
      points integer NOT NULL CHECK(points >= 0),
      earned_date date NOT NULL,
      created_at timestamptz NOT NULL,
      UNIQUE(user_id, event_key)
    );
    CREATE INDEX user_point_events_daily ON user_point_events(user_id, earned_date, kind);
  `);
}

export function down(pgm: MigrationBuilder): void {
  pgm.sql(`
    DROP TABLE user_point_events;
    DROP TABLE user_points;
  `);
}
