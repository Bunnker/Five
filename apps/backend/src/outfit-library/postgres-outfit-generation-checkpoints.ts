import { createHash } from "node:crypto";
import type { Pool } from "pg";
import type {
  OutfitGenerationCheckpoints,
  OutfitGenerationCheckpoint,
} from "./outfit-generation-checkpoint";
import type { OutfitPlan } from "./outfit-library.types";
import { isOutfitSchema } from "./outfit-library.validation";

type CheckpointRow = {
  job_id: string;
  prompt: string;
  state: "started" | "unknown" | "ready" | "stored";
  image_bytes: Buffer | null;
  sha256: string | null;
  declared_model: string | null;
  reproduction_reference: string | null;
  generated_at: Date | string | null;
  asset_id: string | null;
};

export class PostgresOutfitGenerationCheckpoints implements OutfitGenerationCheckpoints {
  constructor(private readonly pool: Pool) {}

  async plan(useId: string): Promise<OutfitPlan | null> {
    const row = (
      await this.pool.query<{ value: unknown }>(
        `SELECT jsonb_build_object('planVersion',plan.plan_version,
      'templateVersion',plan.template_version,'definition',plan.definition,'signature',plan.signature,'createdAt',plan.created_at) AS value
      FROM daily_outfit_uses usage JOIN outfit_plans plan ON plan.plan_version=usage.plan_version
      WHERE usage.use_id=$1 AND usage.status='reserved' AND usage.origin='generated'`,
        [useId],
      )
    ).rows[0];
    if (row === undefined) return null;
    if (!isOutfitSchema("OutfitPlan", row.value))
      throw new Error("Stored generation plan is invalid");
    return { ...row.value, createdAt: new Date(row.value.createdAt).toISOString() };
  }

  async begin(
    input: Parameters<OutfitGenerationCheckpoints["begin"]>[0],
  ): Promise<OutfitGenerationCheckpoint> {
    const client = await this.pool.connect();
    try {
      await client.query("BEGIN");
      await client.query("SELECT pg_advisory_xact_lock(hashtextextended($1,0))", [
        `five:outfit-generation:${input.useId}`,
      ]);
      const active = await client.query(
        `SELECT use_id FROM daily_outfit_uses usage
        WHERE use_id=$1 AND origin='generated' AND status='reserved'
        AND (EXISTS (SELECT 1 FROM day_correction_image_jobs job
          JOIN day_correction_image_slot_currents current ON current.current_job_id=job.job_id
          WHERE job.job_id=$2 AND job.outfit_use_id=usage.use_id AND job.status='claimed')
          OR EXISTS (SELECT 1 FROM daily_content_image_jobs job
            JOIN daily_content_productions production ON production.fortune_date=job.fortune_date
            WHERE job.job_id=$2 AND job.outfit_use_id=usage.use_id AND job.status='claimed'
              AND production.draft_id=usage.draft_id)) FOR UPDATE OF usage`,
        [input.useId, input.jobId],
      );
      if (active.rowCount === 0) {
        await client.query("COMMIT");
        return { kind: "stale" };
      }
      const current = (
        await client.query<CheckpointRow>(
          "SELECT * FROM outfit_generation_checkpoints WHERE use_id=$1 FOR UPDATE",
          [input.useId],
        )
      ).rows[0];
      if (current === undefined) {
        await client.query(
          `INSERT INTO outfit_generation_checkpoints(use_id,job_id,prompt,state,started_at)
          VALUES($1,$2,$3,'started',$4)`,
          [input.useId, input.jobId, input.prompt, input.startedAt],
        );
        await client.query("COMMIT");
        return { kind: "generate" };
      }
      if (current.job_id !== input.jobId || current.prompt !== input.prompt)
        throw new Error("Generation checkpoint identity changed");
      if (current.state === "started")
        await client.query(
          "UPDATE outfit_generation_checkpoints SET state='unknown' WHERE use_id=$1",
          [input.useId],
        );
      await client.query("COMMIT");
      if (current.state === "stored") return { kind: "stored", assetId: current.asset_id! };
      if (current.state !== "ready") return { kind: "unknown" };
      if (
        current.image_bytes === null ||
        createHash("sha256").update(current.image_bytes).digest("hex") !== current.sha256
      )
        throw new Error("Saved generation checksum mismatch");
      return {
        kind: "ready",
        generatedAt: new Date(current.generated_at!).toISOString(),
        image: {
          bytes: current.image_bytes,
          declaredMediaType: "image/png",
          model: current.declared_model!,
          reproductionReference: current.reproduction_reference!,
        },
      };
    } catch (error) {
      await client.query("ROLLBACK").catch(() => undefined);
      throw error;
    } finally {
      client.release();
    }
  }

  async save(input: Parameters<OutfitGenerationCheckpoints["save"]>[0]): Promise<void> {
    const sha = createHash("sha256").update(input.image.bytes).digest("hex");
    const result = await this.pool.query(
      `UPDATE outfit_generation_checkpoints SET state='ready',image_bytes=$4,sha256=$5,
      declared_model=$6,reproduction_reference=$7,generated_at=$8 WHERE use_id=$1 AND job_id=$2 AND prompt=$3
      AND state IN ('started','unknown')`,
      [
        input.useId,
        input.jobId,
        input.prompt,
        input.image.bytes,
        sha,
        input.image.model,
        input.image.reproductionReference,
        input.generatedAt,
      ],
    );
    if (result.rowCount !== 1)
      throw new Error("Generation result cannot replace an existing checkpoint");
  }

  async stored(input: Parameters<OutfitGenerationCheckpoints["stored"]>[0]): Promise<void> {
    // Once the canonical image asset exists, only its identity and checksum stay
    // here. The temporary upload payload is removed to avoid a second image store.
    const result = await this.pool.query(
      `UPDATE outfit_generation_checkpoints SET state='stored',asset_id=$3,image_bytes=NULL
      WHERE use_id=$1 AND job_id=$2 AND state='ready'`,
      [input.useId, input.jobId, input.assetId],
    );
    if (result.rowCount === 0) {
      const previous = await this.pool.query(
        "SELECT 1 FROM outfit_generation_checkpoints WHERE use_id=$1 AND job_id=$2 AND state='stored' AND asset_id=$3",
        [input.useId, input.jobId, input.assetId],
      );
      if (previous.rowCount !== 1) throw new Error("Canonical generated asset was not recorded");
    }
  }

  async unknown(input: Parameters<OutfitGenerationCheckpoints["unknown"]>[0]): Promise<void> {
    await this.pool.query(
      "UPDATE outfit_generation_checkpoints SET state='unknown' WHERE use_id=$1 AND job_id=$2 AND state='started'",
      [input.useId, input.jobId],
    );
  }
}
