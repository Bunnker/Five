import { spawn } from "node:child_process";
import { createHash, randomUUID } from "node:crypto";
import { open, readFile, writeFile, chmod } from "node:fs/promises";
import { join, resolve } from "node:path";
import { tmpdir } from "node:os";
import process from "node:process";
import { URL } from "node:url";
import pg from "pg";

// Local-only, guarded preparation. Never accepts an arbitrary production target.
const base = new URL(process.env.DATABASE_URL ?? "");
if (!["localhost", "127.0.0.1"].includes(base.hostname) || base.pathname !== "/five")
  throw new Error("Only the local Five development database is allowed");
const user = decodeURIComponent(base.username);
const cloneName = `five_login_rehearsal_${randomUUID().replaceAll("-", "")}`;
const clone = new URL(base);
clone.pathname = `/${cloneName}`;
const backup = join(tmpdir(), `five-before-wechat-login-${randomUUID()}.dump`);
const log = backup + ".log";
const root = resolve(".");
const migrationFiles = [
  "000020_create_outfit_library.mts",
  "000021_create_outfit_generation_checkpoints.mts",
  "000022_bind_outfit_generation_selection.mts",
  "000023_allow_legacy_content_outfit_uses.mts",
  "000024_create_day_color_basis_decisions.mts",
  "000025_create_wechat_user_sessions.mts",
];
const quote = (value) => `"${value.replaceAll('"', '""')}"`;
const withClient = async (url, callback) => {
  const client = new pg.Client({ connectionString: url.toString(), statement_timeout: 60000 });
  await client.connect();
  try {
    return await callback(client);
  } finally {
    await client.end();
  }
};
async function lastMigration(url) {
  return withClient(
    url,
    async (client) =>
      (await client.query("SELECT name FROM pgmigrations ORDER BY id DESC LIMIT 1")).rows[0]?.name,
  );
}
async function signatures() {
  return Promise.all(
    migrationFiles.map(async (name) =>
      createHash("sha256")
        .update(await readFile(join(root, "apps/backend/migrations", name)))
        .digest("hex"),
    ),
  );
}
async function fingerprint(url, shape) {
  return withClient(url, async (client) => {
    const tables = shape
      ? Object.keys(shape)
      : (
          await client.query(
            "SELECT table_name FROM information_schema.tables WHERE table_schema='public' AND table_type='BASE TABLE' AND table_name <> 'pgmigrations' ORDER BY table_name",
          )
        ).rows.map((row) => row.table_name);
    const output = {};
    for (const table of tables) {
      const columns =
        shape?.[table].columns ??
        (
          await client.query(
            "SELECT column_name FROM information_schema.columns WHERE table_schema='public' AND table_name=$1 ORDER BY ordinal_position",
            [table],
          )
        ).rows.map((row) => row.column_name);
      const query = `SELECT count(*)::integer AS count, md5(coalesce(string_agg(digest, '' ORDER BY digest), '')) AS hash FROM (SELECT md5(row_to_json(__five_rehearsal_row.*)::text) AS digest FROM (SELECT ${columns.map(quote).join(",")} FROM public.${quote(table)}) __five_rehearsal_row) checks`;
      output[table] = { columns, ...(await client.query(query)).rows[0] };
    }
    return output;
  });
}
function assertEqual(a, b, message) {
  if (JSON.stringify(a) !== JSON.stringify(b)) throw new Error(message);
}
async function run(command, args, options = {}) {
  const stderr = await open(log, "a", 0o600);
  try {
    await new Promise((resolveRun, reject) => {
      const child = spawn(command, args, {
        cwd: root,
        env: { ...process.env, ...options.env },
        stdio: [options.stdin ?? "ignore", options.stdout ?? stderr.fd, stderr.fd],
      });
      child.once("error", reject);
      child.once("exit", (code) =>
        code === 0 ? resolveRun() : reject(new Error(`${command} failed; private log retained`)),
      );
    });
  } finally {
    await stderr.close();
  }
}
let cloneCreated = false;
try {
  const current = await lastMigration(base);
  if (current === "000025_create_wechat_user_sessions") {
    process.stdout.write("Local database is already ready for WeChat login.\n");
    process.exit(0);
  }
  if (current !== "000019_create_content_draft_rebase_events")
    throw new Error("Unexpected migration version; recheck before preparation");
  const initialMigrations = await signatures();
  const before = await fingerprint(base);
  const expected = await withClient(
    base,
    async (client) =>
      (
        await client.query(`
    WITH published AS (SELECT content_version FROM content_lifecycle_audit_events
      WHERE to_state='published' GROUP BY content_version)
    SELECT (SELECT count(*)::integer FROM daily_image_assets) AS image_profiles,
      count(DISTINCT version.content_version || ':' || (slot ->> 'imageSlot') || ':' || asset.asset_id)::integer AS outfit_uses
    FROM content_versions version
    JOIN content_lifecycle_days day ON day.fortune_date=version.fortune_date
    JOIN daily_image_sets image_set ON image_set.content_version=version.content_version
    CROSS JOIN LATERAL jsonb_array_elements(image_set.slots_json) slot
    JOIN daily_image_assets asset ON asset.asset_id=slot ->> 'servedCoverAssetId'
    LEFT JOIN published ON published.content_version=version.content_version
    WHERE slot ->> 'imageSlot' IN ('required_primary','required_alternative','optional')
      AND slot ->> 'deliveryStatus'='active'
      AND (day.active_content_version=version.content_version OR day.scheduled_content_version=version.content_version OR published.content_version IS NOT NULL)
  `)
      ).rows[0],
  );

  const file = await open(backup, "wx", 0o600);
  try {
    await run(
      "docker",
      [
        "exec",
        "five-postgres-1",
        "pg_dump",
        "-U",
        user,
        "-d",
        "five",
        "-Fc",
        "--no-owner",
        "--no-acl",
      ],
      { stdout: file.fd },
    );
  } finally {
    await file.close();
  }
  process.stdout.write("Private backup created; restoring an isolated rehearsal database.\n");
  await withClient(base, async (client) => {
    await client.query(`CREATE DATABASE ${quote(cloneName)}`);
    cloneCreated = true;
  });
  const input = await open(backup, "r");
  try {
    await run(
      "docker",
      [
        "exec",
        "-i",
        "five-postgres-1",
        "pg_restore",
        "--exit-on-error",
        "--no-owner",
        "--no-acl",
        "-U",
        user,
        "-d",
        cloneName,
      ],
      { stdin: input.fd },
    );
  } finally {
    await input.close();
  }
  assertEqual(
    await fingerprint(clone, before),
    before,
    "Restored snapshot differs from the source snapshot",
  );
  await run("pnpm", ["--filter", "@five/backend", "db:migrate", "--no-verbose"], {
    env: { DATABASE_URL: clone.toString() },
  });
  assertEqual(
    await fingerprint(clone, before),
    before,
    "Rehearsed migration changed existing column data",
  );
  if ((await lastMigration(clone)) !== "000025_create_wechat_user_sessions")
    throw new Error("Rehearsal did not reach login migration");
  const derived = await withClient(
    clone,
    async (client) =>
      (
        await client.query(
          "SELECT (SELECT count(*)::integer FROM outfit_image_profile_currents) AS image_profiles, (SELECT count(*)::integer FROM daily_outfit_uses) AS outfit_uses, (SELECT count(*)::integer FROM wechat_users) AS users",
        )
      ).rows[0],
  );
  if (
    derived.image_profiles !== expected.image_profiles ||
    derived.outfit_uses !== expected.outfit_uses ||
    derived.users !== 0
  )
    throw new Error("Rehearsal backfill counts differ from the original projection");
  process.stdout.write(
    `Rehearsal passed; ${Object.keys(before).length} existing tables unchanged.\n`,
  );
  const result = {
    backupPath: backup,
    sourceMigration: current,
    targetMigration: "000025_create_wechat_user_sessions",
    existingTablesVerified: Object.keys(before).length,
    rehearsalDerivedCounts: derived,
    applied: false,
  };
  if (process.argv.includes("--apply")) {
    assertEqual(await signatures(), initialMigrations, "Migration files changed during rehearsal");
    if ((await lastMigration(base)) !== current)
      throw new Error("Source migration changed during rehearsal");
    assertEqual(
      await fingerprint(base, before),
      before,
      "Source data changed during rehearsal; take another backup",
    );
    await run("pnpm", ["--filter", "@five/backend", "db:migrate", "--no-verbose"]);
    assertEqual(
      await fingerprint(base, before),
      before,
      "Post-upgrade existing data verification failed",
    );
    result.applied = true;
    process.stdout.write("Local database upgraded in order; original data unchanged.\n");
  }
  await writeFile(
    join(root, "output/miniprogram/wechat-login-database-preparation.json"),
    JSON.stringify(result, null, 2) + "\n",
  );
  await chmod(backup, 0o600);
} catch (error) {
  process.stderr.write(
    `Local preparation stopped: ${error instanceof Error ? error.message : "unknown failure"}\n`,
  );
  process.exitCode = 1;
} finally {
  if (cloneCreated)
    await withClient(base, (client) =>
      client.query(`DROP DATABASE ${quote(cloneName)} WITH (FORCE)`),
    ).catch(() => {
      process.stderr.write(`Cleanup needed for ${cloneName}\n`);
      process.exitCode = 1;
    });
}
