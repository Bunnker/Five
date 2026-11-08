import { createRequire } from "node:module";
import process from "node:process";
import { URL } from "node:url";
import { spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
const require = createRequire(import.meta.url);
const { Client } = require("pg");
const base = new URL(process.env.DATABASE_URL ?? "");
if (!["localhost", "127.0.0.1"].includes(base.hostname))
  throw Error("Use a local PostgreSQL server for isolated user tests");
const name = "five_users_test_" + randomUUID().replaceAll("-", "");
const test = new URL(base);
test.pathname = "/" + name;
const admin = new Client({ connectionString: base.toString() });
const run = (args) =>
  new Promise((resolve, reject) => {
    const child = spawn("pnpm", args, {
      stdio: "inherit",
      env: {
        ...process.env,
        DATABASE_URL: test.toString(),
        FIVE_USER_OPERATIONS_TEST_DATABASE_URL: test.toString(),
        FIVE_WECHAT_AUTH_TEST_DATABASE_URL: test.toString(),
        FIVE_FAVORITES_TEST_DATABASE_URL: test.toString(),
      },
    });
    child.once("error", reject);
    child.once("exit", (code) =>
      code === 0 ? resolve() : reject(Error("Isolated check failed: " + code)),
    );
  });
await admin.connect();
try {
  await admin.query(`CREATE DATABASE "${name}"`);
  await run(["--filter", "@five/backend", "exec", "node-pg-migrate", "-j", "mts", "up"]);
  await run([
    "--filter",
    "@five/backend",
    "exec",
    "vitest",
    "run",
    "src/user-operations/user-operations.postgres.integration.test.ts",
    "src/wechat-auth/postgres-wechat-auth.store.integration.test.ts",
    "src/favorites/favorites.postgres.integration.test.ts",
  ]);
} finally {
  await admin.query(`DROP DATABASE IF EXISTS "${name}" WITH (FORCE)`);
  await admin.end();
}
