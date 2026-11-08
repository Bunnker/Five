import process from "node:process";
import { URL } from "node:url";
import { spawn } from "node:child_process";
import { open, writeFile } from "node:fs/promises";
import { randomUUID } from "node:crypto";
import { tmpdir } from "node:os";
import { join } from "node:path";
import pg from "pg";
const url = new URL(process.env.DATABASE_URL ?? "");
if (!["localhost", "127.0.0.1"].includes(url.hostname) || url.pathname !== "/five")
  throw new Error("Local Five database only");
const client = new pg.Client({ connectionString: url.toString() });
await client.connect();
async function run(command, args, fd) {
  await new Promise((resolve, reject) => {
    const child = spawn(command, args, { stdio: ["ignore", fd, fd] });
    child.once("error", reject);
    child.once("exit", (code) =>
      code === 0 ? resolve() : reject(new Error("Local preparation failed; private log retained")),
    );
  });
}
try {
  const rows = (await client.query("SELECT name FROM pgmigrations ORDER BY id")).rows.map(
    (r) => r.name,
  );
  if (rows.includes("000026_create_outfit_favorites")) {
    process.stdout.write("Favorites migration already applied.\n");
  } else {
    if (rows.at(-1) !== "000025_create_wechat_user_sessions")
      throw new Error("Unexpected migration state; inspect first");
    const file = join(tmpdir(), `five-before-favorites-${randomUUID()}.dump`),
      backup = await open(file, "wx", 0o600),
      log = await open(file + ".log", "wx", 0o600);
    try {
      await run(
        "docker",
        [
          "exec",
          "five-postgres-1",
          "pg_dump",
          "-U",
          decodeURIComponent(url.username),
          "-d",
          "five",
          "-Fc",
          "--no-owner",
          "--no-acl",
        ],
        backup.fd,
      );
      await run("pnpm", ["--filter", "@five/backend", "db:migrate", "--no-verbose"], log.fd);
    } finally {
      await backup.close();
      await log.close();
    }
    const version = (await client.query("SELECT name FROM pgmigrations ORDER BY id DESC LIMIT 1"))
      .rows[0].name;
    await writeFile(
      "output/miniprogram/favorites-database-preparation.json",
      JSON.stringify({ backupPath: file, from: rows.at(-1), to: version, applied: true }, null, 2) +
        "\n",
    );
    process.stdout.write("Private backup saved; pending additive migrations applied.\n");
  }
  const result = await client.query(
    "SELECT fortune_date::text FROM content_lifecycle_days WHERE active_content_version IS NOT NULL ORDER BY fortune_date DESC LIMIT 5",
  );
  process.stdout.write(
    JSON.stringify({ publicDates: result.rows.map((r) => r.fortune_date) }) + "\n",
  );
} finally {
  await client.end();
}
