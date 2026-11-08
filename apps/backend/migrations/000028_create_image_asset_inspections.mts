import type { MigrationBuilder } from "node-pg-migrate";

export function up(pgm: MigrationBuilder): void {
  pgm.sql(`
    CREATE TABLE image_asset_inspections (
      asset_id varchar(80) NOT NULL REFERENCES daily_image_assets(asset_id),
      revision bigint NOT NULL CHECK (revision BETWEEN 1 AND 9007199254740991),
      inspection_id varchar(80) NOT NULL UNIQUE,
      inspection_json jsonb NOT NULL CHECK (jsonb_typeof(inspection_json)='object'),
      actor_id varchar(80) NOT NULL,
      request_id varchar(128) NOT NULL CHECK (length(request_id) BETWEEN 8 AND 128),
      recorded_at timestamptz NOT NULL,
      PRIMARY KEY(asset_id,revision),
      CHECK ((inspection_json->>'assetId'=asset_id) IS TRUE),
      CHECK ((inspection_json->>'inspectionId'=inspection_id) IS TRUE),
      CHECK (((inspection_json->>'revision')::bigint=revision) IS TRUE),
      CHECK ((inspection_json->>'actorId'=actor_id) IS TRUE)
    );
    CREATE TABLE image_asset_inspection_requests (
      actor_id varchar(80) NOT NULL,
      asset_id varchar(80) NOT NULL REFERENCES daily_image_assets(asset_id),
      idempotency_key varchar(128) NOT NULL CHECK (idempotency_key ~ '^[-A-Za-z0-9_:.]{16,128}$'),
      request_hash char(64) NOT NULL CHECK (request_hash ~ '^[0-9a-f]{64}$'),
      inspection_id varchar(80) NOT NULL REFERENCES image_asset_inspections(inspection_id),
      response_etag varchar(256) NOT NULL,
      PRIMARY KEY(actor_id,asset_id,idempotency_key)
    );
    CREATE FUNCTION protect_image_asset_inspection() RETURNS trigger LANGUAGE plpgsql AS $$
    BEGIN RAISE EXCEPTION 'image inspection history is immutable'; END;
    $$;
    CREATE TRIGGER image_asset_inspections_immutable BEFORE UPDATE OR DELETE ON image_asset_inspections
      FOR EACH ROW EXECUTE FUNCTION protect_image_asset_inspection();
    CREATE TRIGGER image_asset_inspections_no_truncate BEFORE TRUNCATE ON image_asset_inspections
      FOR EACH STATEMENT EXECUTE FUNCTION protect_image_asset_inspection();
    CREATE TRIGGER image_asset_inspection_requests_immutable BEFORE UPDATE OR DELETE ON image_asset_inspection_requests
      FOR EACH ROW EXECUTE FUNCTION protect_image_asset_inspection();
    CREATE TRIGGER image_asset_inspection_requests_no_truncate BEFORE TRUNCATE ON image_asset_inspection_requests
      FOR EACH STATEMENT EXECUTE FUNCTION protect_image_asset_inspection();
  `);
}

export function down(pgm: MigrationBuilder): void {
  pgm.sql(`
    DO $$ BEGIN
      IF EXISTS(SELECT 1 FROM image_asset_inspections) THEN RAISE EXCEPTION 'cannot discard image inspection history'; END IF;
    END $$;
    DROP TABLE image_asset_inspection_requests;
    DROP TABLE image_asset_inspections;
    DROP FUNCTION protect_image_asset_inspection();
  `);
}
