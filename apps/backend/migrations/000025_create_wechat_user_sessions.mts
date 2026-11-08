import type { MigrationBuilder } from "node-pg-migrate";

export function up(pgm: MigrationBuilder): void {
  pgm.sql(`
    CREATE TABLE wechat_users (
      user_id uuid PRIMARY KEY,
      app_id text NOT NULL CHECK (length(app_id) BETWEEN 1 AND 128),
      open_id text NOT NULL CHECK (length(open_id) BETWEEN 1 AND 128),
      created_at timestamptz NOT NULL,
      last_login_at timestamptz NOT NULL,
      UNIQUE (app_id, open_id)
    );
    CREATE TABLE wechat_user_sessions (
      token_hash text PRIMARY KEY CHECK (token_hash ~ '^[a-f0-9]{64}$'),
      user_id uuid NOT NULL REFERENCES wechat_users(user_id) ON DELETE CASCADE,
      created_at timestamptz NOT NULL,
      expires_at timestamptz NOT NULL CHECK (expires_at > created_at),
      revoked_at timestamptz
    );
    CREATE INDEX wechat_user_sessions_expiry ON wechat_user_sessions(expires_at);
    CREATE INDEX wechat_user_sessions_user ON wechat_user_sessions(user_id);
    CREATE TABLE wechat_login_code_claims (
      app_id text NOT NULL,
      code_hash text NOT NULL CHECK (code_hash ~ '^[a-f0-9]{64}$'),
      claimed_at timestamptz NOT NULL,
      expires_at timestamptz NOT NULL CHECK (expires_at > claimed_at),
      PRIMARY KEY (app_id, code_hash)
    );
    CREATE INDEX wechat_login_code_claims_expiry ON wechat_login_code_claims(expires_at);
  `);
}

export function down(pgm: MigrationBuilder): void {
  pgm.sql(`
    LOCK TABLE wechat_users, wechat_user_sessions, wechat_login_code_claims IN ACCESS EXCLUSIVE MODE;
    DO $$ BEGIN
      IF EXISTS (SELECT 1 FROM wechat_users) THEN
        RAISE EXCEPTION 'Wechat user identities must be preserved; repair forward or restore a verified backup';
      END IF;
    END $$;
    DROP TABLE wechat_login_code_claims;
    DROP TABLE wechat_user_sessions;
    DROP TABLE wechat_users;
  `);
}
