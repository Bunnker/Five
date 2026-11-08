import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import type { components } from "@five/api-contract";
import { isOutfitSchema as isAdminContentSchema } from "@five/api-contract/outfit-library";
import { Pool } from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { ContentLifecycleService } from "../content-lifecycle/content-lifecycle.service";
import { PostgresContentLifecycleStore } from "../content-lifecycle/postgres-content-lifecycle.store";
import { StructuredDailyContentGenerator } from "../content-production/structured-daily-content.generator";
import { outfitSlotSnapshot } from "../outfit-library/outfit-slot-snapshot";
import { PostgresDayColorBasisStore } from "./postgres-day-color-basis.store";

const databaseUrl = process.env.FIVE_COLOR_BASIS_TEST_DATABASE_URL;
const describeDatabase = databaseUrl === undefined ? describe.skip : describe;
const instant = "2026-09-08T06:00:00.000Z";
const examples = JSON.parse(
  readFileSync(resolve(process.cwd(), "../../docs/api/examples/outfit-library.json"), "utf8"),
) as Record<string, { example: { value: unknown } }>;
const options = {
  databaseUrl: databaseUrl!,
  dir: resolve(process.cwd(), "migrations"),
  migrationsTable: "pgmigrations",
  log: () => undefined,
  ignorePattern: "(?!0000(?:0[1-9]|1[0-9]|2[0-4])_).*",
};
const input = {
  correctionId: "basis-correction-main",
  expectedRevision: { correctionRevision: 1, draftRevision: 1 },
  command: { mode: "manual", element: "wood", reason: "本日改用木为配色依据" },
  actorId: "basis-test-operator",
  requestId: "basis-request-test",
  occurredAt: instant,
  idempotencyKey: "basis-manual-command-01",
};

describeDatabase("date color basis PostgreSQL transaction", () => {
  let pool: Pool;
  let store: PostgresDayColorBasisStore;
  let changed: components["schemas"]["DayColorBasisChangeResult"];
  const original = new StructuredDailyContentGenerator().generate("2026-09-08");

  beforeAll(async () => {
    if (!new URL(databaseUrl!).pathname.startsWith("/five_color_basis_test_"))
      throw new Error("Color basis tests require a disposable database");
    const { runner } = await import("node-pg-migrate");
    await runner({ ...options, direction: "up" });
    pool = new Pool({ connectionString: databaseUrl, max: 6 });
    store = new PostgresDayColorBasisStore(pool);
    for (const [suffix, date] of [
      ["main", "2026-09-08"],
      ["other", "2026-09-09"],
    ]) {
      await pool.query("INSERT INTO content_lifecycle_days(fortune_date) VALUES($1)", [date]);
      await pool.query(
        `INSERT INTO content_drafts(draft_id,fortune_date,draft_revision,modules,created_at,updated_at) VALUES($1,$2,1,$3::jsonb,$4,$4)`,
        [
          `basis-draft-${suffix}`,
          date,
          JSON.stringify(new StructuredDailyContentGenerator().generate(date!)),
          instant,
        ],
      );
      await pool.query(
        `INSERT INTO content_drafts(draft_id,fortune_date,draft_revision,modules,created_at,updated_at)
         SELECT $2,fortune_date,draft_revision,modules,created_at,updated_at FROM content_drafts WHERE draft_id=$1`,
        [`basis-draft-${suffix}`, `basis-source-${suffix}`],
      );
      await pool.query(
        `INSERT INTO day_corrections(correction_id,draft_id,fortune_date,baseline_lifecycle_revision,correction_revision,status,created_at,updated_at,source_draft_id)
        VALUES($1,$2,$3,0,1,'open',$4,$4,$5)`,
        [
          `basis-correction-${suffix}`,
          `basis-draft-${suffix}`,
          date,
          instant,
          `basis-source-${suffix}`,
        ],
      );
    }
    const template = examples.template?.example.value;
    const plan = examples.plan?.example.value;
    if (
      !isAdminContentSchema("OutfitTemplate", template) ||
      !template.selectedVersion ||
      !isAdminContentSchema("OutfitPlan", plan)
    )
      throw new Error("Invalid library fixtures");
    await pool.query(
      "INSERT INTO outfit_templates(template_id,revision,working_definition,created_at,updated_at) VALUES($1,1,$2::jsonb,$3,$3)",
      [template.templateId, JSON.stringify(template.workingDefinition), instant],
    );
    await pool.query(
      "INSERT INTO outfit_template_versions(template_version,template_id,family_id,definition,created_at) VALUES($1,$2,$3,$4::jsonb,$5)",
      [
        template.selectedVersion.templateVersion,
        template.templateId,
        template.workingDefinition.familyId,
        JSON.stringify(template.selectedVersion.definition),
        instant,
      ],
    );
    await pool.query(
      "INSERT INTO outfit_plans(plan_version,template_version,signature,definition,created_at) VALUES($1,$2,$3,$4::jsonb,$5)",
      [
        plan.planVersion,
        plan.templateVersion,
        plan.signature,
        JSON.stringify(plan.definition),
        instant,
      ],
    );
    await pool.query(
      `INSERT INTO daily_outfit_uses(use_id,revision,fortune_date,draft_id,image_slot,plan_version,origin,status,reason,created_at,updated_at)
      VALUES('basis-use',1,'2026-09-08','basis-draft-main','required_alternative',$1,'generated','reserved','旧配色生成预留',$2,$2)`,
      [plan.planVersion, instant],
    );
    await pool.query(
      `INSERT INTO day_correction_image_jobs(job_id,correction_id,draft_id,fortune_date,image_slot,generation_revision,prompt_version,status,
      attempts,available_at,claimed_at,lease_expires_at,worker_id,attempt_token,actor_id,reason,request_id,requested_at,created_at,outfit_use_id,outfit_selection_snapshot)
      VALUES('basis-old-job','basis-correction-main','basis-draft-main','2026-09-08','required_alternative',3,'five-outfit-plan-v1','queued',0,$1,NULL,NULL,NULL,NULL,'basis-test-operator','旧配色生成','basis-original-request',$1,$1,'basis-use',$2::jsonb)`,
      [instant, JSON.stringify(outfitSlotSnapshot(original, "required_alternative", null))],
    );
    await pool.query(
      `UPDATE day_correction_image_jobs SET status='claimed',attempts=2,claimed_at=$1,
        lease_expires_at=$1::timestamptz+interval '5 minutes',worker_id='fixture-worker',attempt_token='fixture-attempt'
        WHERE job_id='basis-old-job'`,
      [instant],
    );
    await pool.query(
      `INSERT INTO day_correction_image_slot_currents(correction_id,draft_id,fortune_date,image_slot,current_job_id,generation_revision,updated_at)
      VALUES('basis-correction-main','basis-draft-main','2026-09-08','required_alternative','basis-old-job',3,$1)`,
      [instant],
    );
  }, 20000);
  afterAll(async () => pool?.end());

  it("round-trips only the empty decision migration while preserving existing drafts", async () => {
    const { runner } = await import("node-pg-migrate");
    await runner({ ...options, direction: "down", count: 1 });
    expect(
      (await pool.query("SELECT count(*)::int AS count FROM content_drafts")).rows[0].count,
    ).toBe(4);
    await runner({ ...options, direction: "up" });
    expect(
      (await pool.query("SELECT count(*)::int AS count FROM day_color_basis_decisions")).rows[0]
        .count,
    ).toBe(0);
  });

  it("rolls back draft, job and reservation changes if saving the decision fails", async () => {
    await pool.query(`CREATE FUNCTION reject_basis_test_write() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'forced basis decision failure'; END $$;
      CREATE TRIGGER reject_basis_test_write BEFORE INSERT ON day_color_basis_decisions FOR EACH ROW EXECUTE FUNCTION reject_basis_test_write();`);
    try {
      await expect(store.change(input)).rejects.toThrow("forced basis decision failure");
      expect(
        (
          await pool.query(
            "SELECT draft_revision,modules FROM content_drafts WHERE draft_id='basis-draft-main'",
          )
        ).rows[0],
      ).toEqual({ draft_revision: "1", modules: original });
      expect(
        (
          await pool.query(
            "SELECT status,attempts,attempt_token FROM day_correction_image_jobs WHERE job_id='basis-old-job'",
          )
        ).rows[0],
      ).toEqual({ status: "claimed", attempts: 2, attempt_token: "fixture-attempt" });
      expect(
        (await pool.query("SELECT status FROM daily_outfit_uses WHERE use_id='basis-use'")).rows[0]
          .status,
      ).toBe("reserved");
      expect(
        (await pool.query("SELECT count(*)::int AS count FROM outfit_library_events")).rows[0]
          .count,
      ).toBe(0);
    } finally {
      await pool.query(
        "DROP TRIGGER reject_basis_test_write ON day_color_basis_decisions; DROP FUNCTION reject_basis_test_write();",
      );
    }
  });

  it("saves one coherent change for concurrent identical requests and preserves the other date", async () => {
    const results = await Promise.all([store.change(input), store.change(input)]);
    expect(results.map((result) => result.kind).sort()).toEqual(["existing", "updated"]);
    const first = results[0]!;
    if (first.kind !== "updated" && first.kind !== "existing")
      throw new Error("Change was rejected");
    changed = first.result;
    expect(results[1]).toEqual({ kind: results[1]!.kind, result: changed });
    expect(changed.invalidatedImageSlots).toEqual(["required_alternative"]);
    const draft = (
      await pool.query(
        "SELECT draft_revision,modules FROM content_drafts WHERE draft_id='basis-draft-main'",
      )
    ).rows[0];
    expect(draft.draft_revision).toBe("2");
    expect(draft.modules.calendar_algorithm.calendar).toEqual(
      original.calendar_algorithm?.calendar,
    );
    expect(draft.modules.calendar_algorithm.colorBasis).toEqual(changed.decision);
    expect(draft.modules.calendar_algorithm.tiers[0].element).toBe("fire");
    expect(
      (await pool.query("SELECT modules FROM content_drafts WHERE draft_id='basis-source-main'"))
        .rows[0].modules,
    ).toEqual(original);
    expect(
      (await pool.query("SELECT modules FROM content_drafts WHERE draft_id='basis-draft-other'"))
        .rows[0].modules,
    ).toEqual(new StructuredDailyContentGenerator().generate("2026-09-09"));
    expect(
      (
        await pool.query(
          "SELECT status,attempts,attempt_token FROM day_correction_image_jobs WHERE job_id='basis-old-job'",
        )
      ).rows[0],
    ).toEqual({ status: "failed", attempts: 2, attempt_token: null });
    expect(
      (
        await pool.query(
          "SELECT generation_revision FROM day_correction_image_slot_currents WHERE correction_id='basis-correction-main'",
        )
      ).rows[0].generation_revision,
    ).toBe("3");
    expect(
      (await pool.query("SELECT status FROM daily_outfit_uses WHERE use_id='basis-use'")).rows[0]
        .status,
    ).toBe("replacement_required");
    expect(
      (await pool.query("SELECT count(*)::int AS count FROM day_color_basis_decisions")).rows[0]
        .count,
    ).toBe(1);
    expect(
      (await pool.query("SELECT count(*)::int AS count FROM outfit_library_events")).rows[0].count,
    ).toBe(1);
    const event = (await pool.query("SELECT action,snapshot FROM outfit_library_events")).rows[0];
    expect(event.action).toBe("use_replacement_required");
    expect(isAdminContentSchema("DailyOutfitUse", event.snapshot)).toBe(true);
  });

  it("rejects a changed intent under the same key and a different request with a stale revision", async () => {
    expect(
      await store.change({
        ...input,
        command: { mode: "manual", element: "fire", reason: "另一个意图" },
      }),
    ).toEqual({ kind: "idempotency_conflict" });
    expect(await store.change({ ...input, idempotencyKey: "basis-new-stale-command" })).toEqual({
      kind: "revision_mismatch",
      revision: { correctionRevision: 2, draftRevision: 2 },
    });
  });

  it("rejects forging or removing the decision through the generic module editor", async () => {
    const lifecycleStore = new PostgresContentLifecycleStore(pool);
    const lifecycle = new ContentLifecycleService(lifecycleStore, { now: () => new Date(instant) });
    const draft = await lifecycleStore.findDraft("basis-draft-main");
    if (!draft?.modules.calendar_algorithm) throw new Error("Missing draft");
    const module = structuredClone(draft.modules.calendar_algorithm);
    delete module.colorBasis;
    expect(
      await lifecycle.updateDraftModule({
        actorId: input.actorId,
        draftId: draft.draftId,
        expectedDraftRevision: 2,
        moduleCode: "calendar_algorithm",
        module,
        requestId: input.requestId,
      }),
    ).toEqual({ kind: "invalid_state" });
    expect((await lifecycleStore.findDraft(draft.draftId))?.draftRevision).toBe(2);
    const forged = structuredClone(draft.modules.calendar_algorithm);
    forged.colorBasis!.actorId = "forged-operator";
    expect(
      await lifecycle.updateDraftModule({
        actorId: input.actorId,
        draftId: draft.draftId,
        expectedDraftRevision: 2,
        moduleCode: "calendar_algorithm",
        module: forged,
        requestId: input.requestId,
      }),
    ).toEqual({ kind: "invalid_state" });
  });

  it("restores automatic through a new decision linked to the earlier manual choice", async () => {
    const result = await store.change({
      ...input,
      expectedRevision: { correctionRevision: 2, draftRevision: 2 },
      idempotencyKey: "basis-restore-command-01",
      command: { mode: "automatic", reason: "恢复系统配色" },
    });
    if (result.kind !== "updated") throw new Error("Restore was rejected");
    expect(result.result.decision.mode).toBe("automatic");
    expect(result.result.decision.element).toBe("metal");
    const history = await pool.query(
      "SELECT previous_decision_id,decision FROM day_color_basis_decisions ORDER BY draft_revision",
    );
    expect(history.rows[0].decision).toEqual(changed.decision);
    expect(history.rows[1].previous_decision_id).toBe(changed.decision.decisionId);
    expect(
      (await pool.query("SELECT modules FROM content_drafts WHERE draft_id='basis-draft-main'"))
        .rows[0].modules.calendar_algorithm.tiers,
    ).toEqual(original.calendar_algorithm?.tiers);
  });

  it("rejects a decision whose date does not belong to its correction even when its result matches", async () => {
    const wrong = {
      ...changed.decision,
      decisionId: "basis-wrong-date-record",
      fortuneDate: "2026-09-09",
    };
    const wrongResult = { ...changed, fortuneDate: wrong.fortuneDate, decision: wrong };
    await expect(
      pool.query(
        `INSERT INTO day_color_basis_decisions(decision_id,correction_id,draft_id,fortune_date,
      previous_draft_revision,draft_revision,correction_revision,actor_id,idempotency_key,request_hash,decision,result,created_at,request_id)
      VALUES($1,$2,$3,$4,1,2,2,$5,'basis-wrong-date-attempt',$6,$7::jsonb,$8::jsonb,$9,'basis-wrong-date-request')`,
        [
          wrong.decisionId,
          changed.correctionId,
          changed.draftId,
          wrong.fortuneDate,
          wrong.actorId,
          "a".repeat(64),
          JSON.stringify(wrong),
          JSON.stringify(wrongResult),
          instant,
        ],
      ),
    ).rejects.toThrow("another correction or date");
  });

  it("protects decision history from update, deletion, truncate and rollback", async () => {
    for (const statement of [
      "UPDATE day_color_basis_decisions SET actor_id='changed'",
      "DELETE FROM day_color_basis_decisions",
      "TRUNCATE day_color_basis_decisions",
    ])
      await expect(pool.query(statement)).rejects.toThrow();
    const { runner } = await import("node-pg-migrate");
    await expect(runner({ ...options, direction: "down", count: 1 })).rejects.toThrow(
      "color basis decisions must be preserved",
    );
    expect(
      (await pool.query("SELECT count(*)::int AS count FROM day_color_basis_decisions")).rows[0]
        .count,
    ).toBe(2);
  });
});
