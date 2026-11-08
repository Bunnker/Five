import { Inject, Injectable, Logger, type OnApplicationShutdown } from "@nestjs/common";
import { Pool } from "pg";

export const DATABASE_POOL = Symbol("DATABASE_POOL");

export function createPostgresPool(): Pool {
  const connectionString = process.env.DATABASE_URL;
  if (!connectionString) {
    throw new Error(
      "DATABASE_URL is missing. Run the service through the root pnpm dev or pnpm smoke command.",
    );
  }
  const pool = new Pool({
    application_name: "five",
    connectionString,
    connectionTimeoutMillis: 5_000,
    idleTimeoutMillis: 30_000,
    max: 4,
  });
  // pg emits errors from idle clients outside query promises (e.g. a managed DB restart).
  // Handle the event so readiness can fail and recover instead of crashing the HTTP process.
  pool.on("error", () => {
    Logger.warn("PostgreSQL idle connection lost; readiness will recheck connectivity", "Database");
  });
  return pool;
}

@Injectable()
export class PostgresPoolShutdown implements OnApplicationShutdown {
  constructor(@Inject(DATABASE_POOL) private readonly pool: Pool) {}

  async onApplicationShutdown(): Promise<void> {
    await this.pool.end();
  }
}
