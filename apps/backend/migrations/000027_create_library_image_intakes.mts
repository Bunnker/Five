import type { MigrationBuilder } from "node-pg-migrate";

export function up(pgm: MigrationBuilder): void {
  pgm.sql(`
    CREATE TABLE library_image_intakes (
      actor_id varchar(80) NOT NULL CHECK (length(btrim(actor_id)) BETWEEN 1 AND 80),
      idempotency_key varchar(128) NOT NULL CHECK (idempotency_key ~ '^[-A-Za-z0-9_:.]{16,128}$'),
      request_hash char(64) NOT NULL CHECK (request_hash ~ '^[0-9a-f]{64}$'),
      asset_id varchar(80) NOT NULL REFERENCES daily_image_assets(asset_id),
      request_metadata jsonb NOT NULL CHECK (jsonb_typeof(request_metadata)='object'),
      response_json jsonb NOT NULL CHECK (jsonb_typeof(response_json)='object'),
      request_id varchar(128) NOT NULL CHECK (length(request_id) BETWEEN 8 AND 128),
      occurred_at timestamptz NOT NULL,
      PRIMARY KEY (actor_id,idempotency_key)
    );
    CREATE INDEX library_image_intakes_asset_idx ON library_image_intakes(asset_id,occurred_at);
    CREATE FUNCTION protect_library_image_intake() RETURNS trigger LANGUAGE plpgsql AS $$
    BEGIN
      RAISE EXCEPTION 'library image intake receipts are immutable';
    END;
    $$;
    CREATE TRIGGER library_image_intakes_immutable BEFORE UPDATE OR DELETE ON library_image_intakes
      FOR EACH ROW EXECUTE FUNCTION protect_library_image_intake();
    CREATE TRIGGER library_image_intakes_no_truncate BEFORE TRUNCATE ON library_image_intakes
      FOR EACH STATEMENT EXECUTE FUNCTION protect_library_image_intake();
  `);
}

export function down(pgm: MigrationBuilder): void {
  pgm.sql(`
    DO $$ BEGIN
      IF EXISTS(SELECT 1 FROM library_image_intakes) THEN
        RAISE EXCEPTION 'cannot discard library image intake history';
      END IF;
    END $$;
    DROP TABLE library_image_intakes;
    DROP FUNCTION protect_library_image_intake();
  `);
}
