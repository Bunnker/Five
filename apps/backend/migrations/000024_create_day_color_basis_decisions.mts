import type { MigrationBuilder } from "node-pg-migrate";

export function up(pgm: MigrationBuilder): void {
  pgm.sql(`
    CREATE TABLE day_color_basis_decisions (
      decision_id text PRIMARY KEY,
      correction_id text NOT NULL REFERENCES day_corrections(correction_id),
      draft_id text NOT NULL REFERENCES content_drafts(draft_id),
      fortune_date date NOT NULL,
      previous_decision_id text REFERENCES day_color_basis_decisions(decision_id),
      previous_draft_revision bigint NOT NULL CHECK (previous_draft_revision > 0),
      draft_revision bigint NOT NULL CHECK (draft_revision = previous_draft_revision + 1),
      correction_revision bigint NOT NULL CHECK (correction_revision > 0),
      actor_id text NOT NULL,
      request_id text NOT NULL CHECK (length(request_id) BETWEEN 8 AND 128),
      idempotency_key text NOT NULL CHECK (idempotency_key ~ '^[-A-Za-z0-9_:.]{16,128}$'),
      request_hash text NOT NULL CHECK (request_hash ~ '^[a-f0-9]{64}$'),
      decision jsonb NOT NULL,
      result jsonb NOT NULL,
      created_at timestamptz NOT NULL,
      UNIQUE (actor_id, correction_id, idempotency_key),
      CHECK (jsonb_typeof(decision) = 'object' AND jsonb_typeof(result) = 'object'),
      CHECK ((result->'decision') IS NOT DISTINCT FROM decision),
      CHECK ((result->>'correctionId') IS NOT DISTINCT FROM correction_id),
      CHECK ((result->>'draftId') IS NOT DISTINCT FROM draft_id),
      CHECK ((result->>'fortuneDate') IS NOT DISTINCT FROM fortune_date::text),
      CHECK (((result->>'draftRevision')::bigint) IS NOT DISTINCT FROM draft_revision),
      CHECK (((result->>'correctionRevision')::bigint) IS NOT DISTINCT FROM correction_revision),
      CHECK ((decision->>'decisionId') IS NOT DISTINCT FROM decision_id),
      CHECK ((decision->>'fortuneDate') IS NOT DISTINCT FROM fortune_date::text),
      CHECK ((decision->>'actorId') IS NOT DISTINCT FROM actor_id),
      CHECK (decision->>'mode' IN ('automatic', 'manual') AND decision ? 'mode'),
      CHECK (decision->>'element' IN ('wood','fire','earth','metal','water') AND decision ? 'element'),
      CHECK (decision->>'originalElement' IN ('wood','fire','earth','metal','water') AND decision ? 'originalElement'),
      CHECK (decision->>'mode' <> 'automatic' OR decision->>'element' = decision->>'originalElement'),
      CHECK (length(btrim(decision->>'reason')) BETWEEN 1 AND 500 AND decision ? 'reason'),
      CHECK (((decision->>'changedAt')::timestamptz) IS NOT DISTINCT FROM created_at)
    );
    CREATE INDEX day_color_basis_decisions_draft ON day_color_basis_decisions(draft_id, draft_revision);
    CREATE FUNCTION check_day_color_basis_owner() RETURNS trigger LANGUAGE plpgsql AS $$
    BEGIN
      IF NOT EXISTS (SELECT 1 FROM day_corrections correction
        JOIN content_drafts draft ON draft.draft_id = correction.draft_id
        WHERE correction.correction_id = NEW.correction_id AND correction.draft_id = NEW.draft_id
          AND correction.fortune_date = NEW.fortune_date AND draft.fortune_date = NEW.fortune_date)
      THEN RAISE EXCEPTION 'color basis decision belongs to another correction or date'; END IF;
      RETURN NEW;
    END $$;
    CREATE TRIGGER day_color_basis_decisions_owner BEFORE INSERT ON day_color_basis_decisions
      FOR EACH ROW EXECUTE FUNCTION check_day_color_basis_owner();
    CREATE TRIGGER day_color_basis_decisions_append_only BEFORE UPDATE OR DELETE ON day_color_basis_decisions
      FOR EACH ROW EXECUTE FUNCTION reject_content_lifecycle_append_mutation();
    CREATE TRIGGER day_color_basis_decisions_no_truncate BEFORE TRUNCATE ON day_color_basis_decisions
      FOR EACH STATEMENT EXECUTE FUNCTION reject_content_lifecycle_append_mutation();
  `);
}

export function down(pgm: MigrationBuilder): void {
  pgm.sql(`
    DO $$ BEGIN
      IF EXISTS (SELECT 1 FROM day_color_basis_decisions) THEN
        RAISE EXCEPTION 'color basis decisions must be preserved; repair forward or restore a verified backup';
      END IF;
    END $$;
    DROP TABLE day_color_basis_decisions;
    DROP FUNCTION check_day_color_basis_owner();
  `);
}
