import { resolve } from "node:path";
import { Pool } from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

const databaseUrl = process.env.FIVE_AUDIENCE_SHARING_TEST_DATABASE_URL;
const describeDatabase = databaseUrl === undefined ? describe.skip : describe;

describeDatabase("poster audience migration preserves legacy intent", () => {
  let pool: Pool;
  const migrate = async (direction: "up" | "down") => {
    const { runner } = await import("node-pg-migrate");
    return runner({
      databaseUrl: databaseUrl!,
      dir: resolve(process.cwd(), "migrations"),
      direction,
      count: 1,
      migrationsTable: "pgmigrations",
      log: () => undefined,
    });
  };
  beforeAll(async () => {
    const target = new URL(databaseUrl!);
    if (!target.pathname.includes("test") || !["localhost", "127.0.0.1"].includes(target.hostname))
      throw Error("Isolated local test database required");
    pool = new Pool({ connectionString: databaseUrl });
  });
  afterAll(async () => pool?.end());

  it("upgrades a real pre-38 legacy row, separates both channel intents, and refuses lossy rollback", async () => {
    await migrate("down");
    await pool.query(`INSERT INTO poster_jobs(job_id,fortune_date,source_content_version,current_active_content_version,poster_template_version,channel_id,landing_url)
      VALUES('legacy-migration-intent','2026-08-03','legacy-migration-version','legacy-migration-version','template-v1','organic','https://five.example.com/daily/2026-08-03')`);
    await migrate("up");
    expect(
      (
        await pool.query(
          "SELECT job_id,audience,delivery_identity FROM poster_jobs WHERE job_id='legacy-migration-intent'",
        )
      ).rows,
    ).toEqual([{ job_id: "legacy-migration-intent", audience: null, delivery_identity: null }]);
    for (const audience of ["women", "men"])
      await pool.query(
        `INSERT INTO poster_jobs(job_id,fortune_date,source_content_version,current_active_content_version,poster_template_version,channel_id,landing_url,audience,delivery_identity)
      VALUES($1,'2026-08-03','legacy-migration-version','legacy-migration-version','template-v1','organic','https://five.example.com/daily/2026-08-03',$2,$3)`,
        [`migration-${audience}`, audience, "a".repeat(64)],
      );
    expect(
      (await pool.query("SELECT count(*)::int AS count FROM poster_jobs")).rows[0]!.count,
    ).toBe(3);
    await expect(migrate("down")).rejects.toThrow("cannot discard poster channel identity");
    expect(
      (await pool.query("SELECT count(*)::int AS count FROM poster_jobs")).rows[0]!.count,
    ).toBe(3);
    await pool.query(
      "DELETE FROM poster_jobs WHERE job_id LIKE 'migration-%' OR job_id='legacy-migration-intent'",
    );
    await migrate("down");
    await migrate("up");
  });
});
