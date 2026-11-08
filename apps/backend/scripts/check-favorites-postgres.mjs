import process from "node:process";
import console from "node:console";
import { URL } from "node:url";
import { spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import pg from "pg";

const { Client } = pg;
const value = process.env.DATABASE_URL;
if (!value) throw new Error("DATABASE_URL is required for the isolated Favorites check");
const base = new URL(value);
if (
  !["postgres:", "postgresql:"].includes(base.protocol) ||
  !["localhost", "127.0.0.1", "[::1]"].includes(base.hostname)
) {
  throw new Error("This check only creates a disposable database on local PostgreSQL");
}
const databaseName = `five_favorites_test_${randomUUID().replaceAll("-", "")}`;
const test = new URL(base);
test.pathname = `/${databaseName}`;
let created = false;
let activeChild;
let stopping = false;

async function withAdmin(action) {
  const client = new Client({ connectionString: base.toString() });
  await client.connect();
  try {
    return await action(client);
  } finally {
    await client.end();
  }
}
async function cleanup() {
  if (!created) return;
  await withAdmin(async (client) => {
    await client.query(`DROP DATABASE IF EXISTS "${databaseName}" WITH (FORCE)`);
  });
  created = false;
}
async function run(args, extra = {}) {
  if (stopping) throw new Error("Check interrupted");
  await new Promise((resolve, reject) => {
    activeChild = spawn("pnpm", args, {
      env: { ...process.env, DATABASE_URL: test.toString(), ...extra },
      stdio: "inherit",
    });
    activeChild.once("error", reject);
    activeChild.once("exit", (code) => {
      activeChild = undefined;
      if (code === 0) resolve();
      else reject(new Error(`Check step exited ${code}`));
    });
  });
}
for (const signal of ["SIGINT", "SIGTERM"])
  process.once(signal, () => {
    stopping = true;
    activeChild?.kill("SIGTERM");
  });
try {
  await withAdmin(async (client) => {
    await client.query(`CREATE DATABASE "${databaseName}"`);
    created = true;
  });
  console.log("Created an isolated local Favorites test database.");
  await run(["--filter", "@five/backend", "db:migrate", "--no-verbose"]);
  await run(
    [
      "--filter",
      "@five/backend",
      "exec",
      "vitest",
      "run",
      "src/favorites/favorites.postgres.integration.test.ts",
    ],
    {
      FIVE_FAVORITES_TEST_DATABASE_URL: test.toString(),
    },
  );
  console.log("Favorites migration and PostgreSQL integration passed.");
  const testClient = new Client({ connectionString: test.toString() });
  await testClient.connect();
  let rollbackCount;
  try {
    rollbackCount = (
      await testClient.query(
        "SELECT count(*)::int AS count FROM pgmigrations WHERE id >= (SELECT id FROM pgmigrations WHERE name='000026_create_outfit_favorites')",
      )
    ).rows[0].count;
    if (!rollbackCount) throw new Error("Favorites migration missing");
  } finally {
    await testClient.end();
  }
  await run(["--filter", "@five/backend", "db:rollback", String(rollbackCount), "--no-verbose"]);
  await run(["--filter", "@five/backend", "db:migrate", "--no-verbose"]);
  console.log("Empty Favorites migration rollback and reapply passed.");
} catch {
  // Do not echo connection strings, database driver errors or secrets inherited in env.
  console.error("Favorites PostgreSQL check failed; inspect the bounded test output above.");
  process.exitCode = 1;
} finally {
  await cleanup().catch(() => {
    console.error(`Could not remove disposable database ${databaseName}`);
    process.exitCode = 1;
  });
}
