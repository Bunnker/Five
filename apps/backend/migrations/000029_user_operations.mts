import type { MigrationBuilder } from "node-pg-migrate";
export function up(pgm: MigrationBuilder): void {
  pgm.sql(`
    ALTER TABLE wechat_users
      ADD COLUMN nickname varchar(32) NOT NULL DEFAULT '',
      ADD COLUMN avatar_jpeg bytea,
      ADD COLUMN preferences jsonb NOT NULL DEFAULT '{"audience":"all","scenes":[]}',
      ADD COLUMN account_status text NOT NULL DEFAULT 'active' CHECK(account_status IN ('active','suspended','closed')),
      ADD COLUMN account_revision integer NOT NULL DEFAULT 1 CHECK(account_revision > 0),
      ADD COLUMN deletion_requested_at timestamptz,
      ADD CONSTRAINT wechat_avatar_size CHECK(avatar_jpeg IS NULL OR octet_length(avatar_jpeg) <= 90000);
    CREATE INDEX wechat_users_operations ON wechat_users(account_status,created_at DESC,user_id);
    CREATE TABLE user_operation_events (
      event_id uuid PRIMARY KEY, user_id uuid NOT NULL REFERENCES wechat_users(user_id),
      actor_kind text NOT NULL CHECK(actor_kind IN ('user','admin')), actor_id text NOT NULL,
      action text NOT NULL, reason varchar(2000) NOT NULL, before_revision integer NOT NULL,
      after_revision integer NOT NULL, occurred_at timestamptz NOT NULL
    );
    CREATE INDEX user_operation_events_user ON user_operation_events(user_id,occurred_at DESC,event_id);
    CREATE TABLE user_operation_receipts (
      actor_id text NOT NULL, idempotency_key varchar(128) NOT NULL, user_id uuid NOT NULL REFERENCES wechat_users(user_id),
      request_hash text NOT NULL, result jsonb NOT NULL, created_at timestamptz NOT NULL,
      PRIMARY KEY(actor_id,idempotency_key)
    );
    ALTER TABLE feedback_reports
      ADD COLUMN user_id uuid REFERENCES wechat_users(user_id), ADD COLUMN look_id varchar(128),
      ADD COLUMN handling_note varchar(2000) NOT NULL DEFAULT '',
      ADD COLUMN revision integer NOT NULL DEFAULT 1 CHECK(revision > 0),
      DROP CONSTRAINT feedback_reports_status_check,
      ADD CONSTRAINT feedback_reports_status_check CHECK(status IN ('received','in_progress','resolved'));
    CREATE INDEX feedback_reports_user ON feedback_reports(user_id,created_at DESC,feedback_id);
  `);
}
export function down(pgm: MigrationBuilder): void {
  pgm.sql(`DO $$ BEGIN
    IF EXISTS(SELECT 1 FROM user_operation_events) OR EXISTS(SELECT 1 FROM feedback_reports WHERE user_id IS NOT NULL)
      THEN RAISE EXCEPTION 'User operations contain real data; restore a verified backup or repair forward'; END IF;
    END $$;
    ALTER TABLE feedback_reports DROP CONSTRAINT feedback_reports_status_check;
    ALTER TABLE feedback_reports ADD CONSTRAINT feedback_reports_status_check CHECK(status='received');
    ALTER TABLE feedback_reports DROP COLUMN user_id, DROP COLUMN look_id, DROP COLUMN handling_note, DROP COLUMN revision;
    DROP TABLE user_operation_receipts; DROP TABLE user_operation_events;
    ALTER TABLE wechat_users DROP COLUMN nickname, DROP COLUMN avatar_jpeg, DROP COLUMN preferences,
      DROP COLUMN account_status, DROP COLUMN account_revision, DROP COLUMN deletion_requested_at;
  `);
}
