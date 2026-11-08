import { randomUUID } from "node:crypto";

import { Pool } from "pg";

import { adminSecurityCryptoFromEnvironment } from "../src/admin-auth/admin-auth.configuration";
import { initializeOutfitTemplates } from "../src/outfit-library/outfit-library.seeds";
import { OutfitLibraryService } from "../src/outfit-library/outfit-library.service";
import { OutfitLibraryCursor } from "../src/outfit-library/outfit-library.tokens";
import { PostgresOutfitLibraryStore } from "../src/outfit-library/postgres-outfit-library.store";
import { RequestContextResolver } from "../src/request-context/request-context-resolver";
import { SystemClock } from "../src/request-context/system-clock";

async function main(): Promise<void> {
  if (!process.env.DATABASE_URL) throw new Error("DATABASE_URL is required");
  const crypto = adminSecurityCryptoFromEnvironment(process.env);
  const pool = new Pool({ connectionString: process.env.DATABASE_URL });
  try {
    const library = new OutfitLibraryService(
      new PostgresOutfitLibraryStore(
        pool,
        new OutfitLibraryCursor((payload) =>
          crypto.digester.digest("outfit-library-cursor", payload),
        ),
      ),
    );
    const resolver = new RequestContextResolver(new SystemClock());
    const result = await initializeOutfitTemplates(library, (idempotencyKey) => ({
      actorId: "system-outfit-seeds",
      idempotencyKey,
      requestId: `seed-outfit-${randomUUID()}`,
      occurredAt: resolver.resolve().responseGeneratedAt,
    }));
    process.stdout.write(`${JSON.stringify(result)}\n`);
    if (result.conflicts.length > 0) process.exitCode = 1;
  } finally {
    await pool.end();
  }
}

main().catch(() => {
  process.stderr.write("搭配模板初始化未完成，请核对数据库迁移与本地配置后重试。\n");
  process.exitCode = 1;
});
