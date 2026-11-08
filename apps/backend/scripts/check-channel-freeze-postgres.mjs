import { randomUUID } from "node:crypto";
import { spawn } from "node:child_process";
import { fileURLToPath, URL } from "node:url";
import process from "node:process";
import console from "node:console";
import { Client } from "pg";

async function main() {
  if (!process.env.DATABASE_URL) throw new Error("DATABASE_URL is required");
  const target = new URL(process.env.DATABASE_URL);
  if (!["localhost", "127.0.0.1", "[::1]"].includes(target.hostname))
    throw new Error("Channel freeze verification requires a local PostgreSQL server");
  for (const testFile of [
    "src/content-production/automatic-library-reuse.integration.test.ts",
    "src/content-lifecycle/channel-freeze.integration.test.ts",
    "src/outfit-library/outfit-channel-selection.integration.test.ts",
    "src/outfit-library/outfit-channel-generation.integration.test.ts",
  ]) {
    const databaseName = `five_channel_freeze_test_${randomUUID().replaceAll("-", "")}`;
    const adminUrl = new URL(target);
    adminUrl.pathname = "/postgres";
    const client = new Client({ connectionString: adminUrl.toString() });
    await client.connect();
    let created = false;
    try {
      await client.query(`CREATE DATABASE "${databaseName}"`);
      created = true;
      target.pathname = `/${databaseName}`;
      console.log("Created an isolated local channel-freeze test database.");
      const exitCode = await new Promise((resolve, reject) => {
        const child = spawn("pnpm", ["exec", "vitest", "run", testFile], {
          cwd: fileURLToPath(new URL("../", import.meta.url)),
          env: { ...process.env, FIVE_CHANNEL_FREEZE_TEST_DATABASE_URL: target.toString() },
          stdio: "inherit",
        });
        child.once("error", reject);
        child.once("exit", (code) => resolve(code ?? 1));
      });
      if (exitCode !== 0) process.exitCode = 1;
    } finally {
      try {
        // Only the unique database successfully created by this run is eligible.
        if (created) {
          await client.query(`DROP DATABASE "${databaseName}" WITH (FORCE)`);
          console.log("Removed only this run's isolated test database.");
        }
      } finally {
        await client.end();
      }
    }
  }
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : "Channel freeze verification failed");
  process.exitCode = 1;
});
