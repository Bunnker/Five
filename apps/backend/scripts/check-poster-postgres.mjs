import { spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import process from "node:process";
import { URL } from "node:url";

import pg from "pg";

const { Client } = pg;
const databaseName = `five_integration_test_${process.pid}_${randomUUID().replaceAll("-", "")}`;
const productionDatabaseName = `five_prod_test_${process.pid}_${randomUUID().replaceAll("-", "").slice(0, 16)}`;
const rebaseDatabaseName = `five_rebase_test_${process.pid}_${randomUUID().replaceAll("-", "").slice(0, 16)}`;
const outfitDatabaseName = `five_outfit_test_${process.pid}_${randomUUID().replaceAll("-", "").slice(0, 16)}`;
const outfitOperationsDatabaseName = `five_outfit_ops_test_${process.pid}_${randomUUID().replaceAll("-", "").slice(0, 16)}`;
const imageInspectionDatabaseName = `five_image_inspection_test_${process.pid}_${randomUUID().replaceAll("-", "").slice(0, 16)}`;
const imageIntakeDatabaseName = `five_image_intake_test_${process.pid}_${randomUUID().replaceAll("-", "").slice(0, 16)}`;
const colorBasisDatabaseName = `five_color_basis_test_${process.pid}_${randomUUID().replaceAll("-", "").slice(0, 16)}`;
const pnpm = process.platform === "win32" ? "pnpm.cmd" : "pnpm";
const createdDatabaseNames = new Set();
let activeChild = null;
let baseUrlForCleanup = null;
let cleanupPromise = null;
let receivedSignal = null;
let setupPromise = Promise.resolve();

function checkedDatabaseUrl(value) {
  if (value === undefined || value.trim().length === 0) {
    throw new Error("DATABASE_URL is required for the PostgreSQL integration check");
  }
  const url = new URL(value);
  if (url.protocol !== "postgres:" && url.protocol !== "postgresql:") {
    throw new Error("DATABASE_URL must use PostgreSQL");
  }
  return url;
}

function run(args, environment) {
  return new Promise((resolveRun, rejectRun) => {
    const child = spawn(pnpm, args, {
      env: {
        ...process.env,
        ...environment,
      },
      stdio: "inherit",
    });
    activeChild = child;
    child.once("error", (error) => {
      if (activeChild === child) {
        activeChild = null;
      }
      rejectRun(error);
    });
    child.once("exit", (code, signal) => {
      if (activeChild === child) {
        activeChild = null;
      }
      if (code === 0) {
        resolveRun();
        return;
      }
      rejectRun(
        new Error(
          `PostgreSQL integration check command exited with code ${code ?? "none"} and signal ${signal ?? "none"}`,
        ),
      );
    });
  });
}

function signalExitCode(signal) {
  return signal === "SIGINT" ? 130 : 143;
}

async function dropDisposableDatabase(baseUrl, targetDatabaseName) {
  const client = new Client({ connectionString: baseUrl.toString() });
  await client.connect();
  try {
    await client.query(
      "SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname = $1 AND pid <> pg_backend_pid()",
      [targetDatabaseName],
    );
    await client.query(`DROP DATABASE IF EXISTS "${targetDatabaseName}" WITH (FORCE)`);
    createdDatabaseNames.delete(targetDatabaseName);
  } finally {
    await client.end();
  }
}

function cleanupDisposableDatabase() {
  if (cleanupPromise !== null) {
    return cleanupPromise;
  }
  if (baseUrlForCleanup === null) {
    return Promise.resolve();
  }
  cleanupPromise = (async () => {
    for (const targetDatabaseName of [...createdDatabaseNames]) {
      await dropDisposableDatabase(baseUrlForCleanup, targetDatabaseName);
    }
  })();
  return cleanupPromise;
}

function assertNotInterrupted() {
  if (receivedSignal !== null) {
    throw new Error(`PostgreSQL integration check interrupted by ${receivedSignal}`);
  }
}

function handleSignal(signal) {
  if (receivedSignal !== null) {
    return;
  }
  receivedSignal = signal;
  activeChild?.kill("SIGTERM");
  void setupPromise
    .catch(() => undefined)
    .then(() => cleanupDisposableDatabase())
    .then(
      () => process.exit(signalExitCode(signal)),
      () => {
        process.stderr.write("PostgreSQL integration check cleanup failed after interruption.\n");
        process.exit(1);
      },
    );
}

process.once("SIGINT", () => handleSignal("SIGINT"));
process.once("SIGTERM", () => handleSignal("SIGTERM"));

async function createDisposableDatabase(baseUrl, targetDatabaseName) {
  const client = new Client({ connectionString: baseUrl.toString() });
  try {
    await client.connect();
    await client.query(`CREATE DATABASE "${targetDatabaseName}"`);
    createdDatabaseNames.add(targetDatabaseName);
  } finally {
    await client.end();
  }
}

async function emptyAuditMigrationCount(databaseUrl) {
  const client = new Client({ connectionString: databaseUrl.toString() });
  try {
    await client.connect();
    const result = await client.query(`
      SELECT
        (SELECT count(*)::text FROM content_draft_rebase_events) AS event_count,
        (SELECT count(*)::text
           FROM pgmigrations
          WHERE name = '000019_create_content_draft_rebase_events') AS migration_count,
        (SELECT count(*)::text FROM pgmigrations WHERE name >= '000019_') AS successor_count
    `);
    if (result.rows[0]?.event_count !== "0" || result.rows[0]?.migration_count !== "1") {
      throw new Error("Refusing to roll back a non-empty or unapplied rebase audit migration");
    }
    return Number(result.rows[0].successor_count);
  } finally {
    await client.end();
  }
}

async function checkOutfitLibrary(baseUrl) {
  const outfitUrl = new URL(baseUrl);
  outfitUrl.pathname = `/${outfitDatabaseName}`;
  setupPromise = createDisposableDatabase(baseUrl, outfitDatabaseName);
  await setupPromise;
  assertNotInterrupted();
  await run(
    [
      "--filter",
      "@five/backend",
      "exec",
      "vitest",
      "run",
      "src/outfit-library/outfit-library-migration.integration.test.ts",
    ],
    { FIVE_OUTFIT_LIBRARY_TEST_DATABASE_URL: outfitUrl.toString() },
  );
  await dropDisposableDatabase(baseUrl, outfitDatabaseName);
  const operationsUrl = new URL(baseUrl);
  operationsUrl.pathname = `/${outfitOperationsDatabaseName}`;
  setupPromise = createDisposableDatabase(baseUrl, outfitOperationsDatabaseName);
  await setupPromise;
  assertNotInterrupted();
  await run(
    [
      "--filter",
      "@five/backend",
      "exec",
      "vitest",
      "run",
      "src/outfit-library/outfit-library-http.integration.test.ts",
    ],
    { FIVE_OUTFIT_LIBRARY_OPERATIONS_TEST_DATABASE_URL: operationsUrl.toString() },
  );
  await dropDisposableDatabase(baseUrl, outfitOperationsDatabaseName);
}

async function checkImageInspection(baseUrl) {
  const url = new URL(baseUrl);
  url.pathname = `/${imageInspectionDatabaseName}`;
  setupPromise = createDisposableDatabase(baseUrl, imageInspectionDatabaseName);
  await setupPromise;
  assertNotInterrupted();
  await run(
    [
      "--filter",
      "@five/backend",
      "exec",
      "vitest",
      "run",
      "src/outfit-library/image-inspection.integration.test.ts",
    ],
    { FIVE_IMAGE_INSPECTION_TEST_DATABASE_URL: url.toString() },
  );
  await dropDisposableDatabase(baseUrl, imageInspectionDatabaseName);
}

async function checkImageIntake(baseUrl) {
  const url = new URL(baseUrl);
  url.pathname = `/${imageIntakeDatabaseName}`;
  setupPromise = createDisposableDatabase(baseUrl, imageIntakeDatabaseName);
  await setupPromise;
  assertNotInterrupted();
  await run(
    [
      "--filter",
      "@five/backend",
      "exec",
      "vitest",
      "run",
      "src/outfit-library/outfit-image-intake.integration.test.ts",
    ],
    {
      FIVE_IMAGE_INTAKE_TEST_DATABASE_URL: url.toString(),
    },
  );
  await dropDisposableDatabase(baseUrl, imageIntakeDatabaseName);
}

async function checkDayColorBasis(baseUrl) {
  for (const [suffix, file, variable] of [
    [
      "store",
      "src/day-correction/postgres-day-color-basis.integration.test.ts",
      "FIVE_COLOR_BASIS_TEST_DATABASE_URL",
    ],
    [
      "http",
      "src/day-correction/day-color-basis-http.integration.test.ts",
      "FIVE_COLOR_BASIS_HTTP_TEST_DATABASE_URL",
    ],
  ]) {
    const targetName = `${colorBasisDatabaseName}_${suffix}`;
    const url = new URL(baseUrl);
    url.pathname = `/${targetName}`;
    setupPromise = createDisposableDatabase(baseUrl, targetName);
    await setupPromise;
    assertNotInterrupted();
    await run(["--filter", "@five/backend", "exec", "vitest", "run", file], {
      [variable]: url.toString(),
    });
    await dropDisposableDatabase(baseUrl, targetName);
  }
}

async function main() {
  const baseUrl = checkedDatabaseUrl(process.env.DATABASE_URL);
  baseUrlForCleanup = baseUrl;
  const testUrl = new URL(baseUrl);
  testUrl.pathname = `/${databaseName}`;

  try {
    if (process.argv.includes("--image-inspection-only")) {
      await checkImageInspection(baseUrl);
      return;
    }
    if (process.argv.includes("--image-intake-only")) {
      await checkImageIntake(baseUrl);
      return;
    }
    if (process.argv.includes("--day-color-basis-only")) {
      await checkDayColorBasis(baseUrl);
      return;
    }
    if (process.argv.includes("--outfit-library-only")) {
      await checkOutfitLibrary(baseUrl);
      await checkImageIntake(baseUrl);
      await checkImageInspection(baseUrl);
      return;
    }
    setupPromise = createDisposableDatabase(baseUrl, databaseName);
    await setupPromise;
    assertNotInterrupted();
    await run(["--filter", "@five/backend", "exec", "node-pg-migrate", "-j", "mts", "up"], {
      DATABASE_URL: testUrl.toString(),
    });
    if (process.argv.includes("--image-withdrawal-only")) {
      await run(
        [
          "--filter",
          "@five/backend",
          "exec",
          "vitest",
          "run",
          "src/daily-images/postgres-daily-image-assets.integration.test.ts",
          "src/day-correction/postgres-day-correction.integration.test.ts",
          "--maxWorkers=1",
        ],
        { FIVE_CONTENT_LIFECYCLE_TEST_DATABASE_URL: testUrl.toString() },
      );
      return;
    }
    // This test intentionally rolls the migration chain back to 000005. Run it
    // before repository tests create valid password-only administrator rows,
    // which 000014 must refuse to convert back into legacy TOTP accounts.
    await run(
      [
        "--filter",
        "@five/backend",
        "exec",
        "vitest",
        "run",
        "src/daily-images/postgres-daily-image-migration.integration.test.ts",
      ],
      {
        FIVE_CONTENT_LIFECYCLE_TEST_DATABASE_URL: testUrl.toString(),
      },
    );
    await run(
      [
        "--filter",
        "@five/backend",
        "exec",
        "vitest",
        "run",
        "src/public-content/public-content-18h-migration.integration.test.ts",
      ],
      {
        FIVE_PUBLIC_WINDOW_MIGRATION_TEST_DATABASE_URL: testUrl.toString(),
      },
    );
    // The rebase event table is intentionally append-only and rejects TRUNCATE, including
    // parent-table CASCADE. Older repository fixtures own this disposable database and reset
    // parent tables between tests, so keep them on their pre-rebase schema. Migration 000019 and
    // its rollback refusal are exercised below in a dedicated isolated database.
    const sharedAuditCount = await emptyAuditMigrationCount(testUrl);
    await run(
      [
        "--filter",
        "@five/backend",
        "exec",
        "node-pg-migrate",
        "-j",
        "mts",
        "down",
        String(sharedAuditCount),
      ],
      {
        DATABASE_URL: testUrl.toString(),
      },
    );
    await run(
      [
        "--filter",
        "@five/backend",
        "exec",
        "vitest",
        "run",
        "--no-file-parallelism",
        "src/content-release/postgres-content-release-migration.integration.test.ts",
        "src/content-release/postgres-content-release.store.integration.test.ts",
        "src/content-release/content-release-public-flow.integration.test.ts",
      ],
      {
        FIVE_CONTENT_RELEASE_TEST_DATABASE_URL: testUrl.toString(),
      },
    );
    await run(
      [
        "--filter",
        "@five/backend",
        "exec",
        "vitest",
        "run",
        "src/poster/postgres-poster-job.repository.integration.test.ts",
        "src/feedback/postgres-feedback-report.repository.integration.test.ts",
        "src/admin-auth/postgres-admin-security.store.integration.test.ts",
        "src/admin-operations/postgres-admin-operations.store.integration.test.ts",
        "src/content-lifecycle/postgres-content-lifecycle.store.integration.test.ts",
        "src/daily-images/postgres-daily-image-assets.integration.test.ts",
        "src/product-analytics/postgres-analytics-event.repository.integration.test.ts",
      ],
      {
        FIVE_FEEDBACK_TEST_DATABASE_URL: testUrl.toString(),
        FIVE_ADMIN_SECURITY_TEST_DATABASE_URL: testUrl.toString(),
        FIVE_POSTER_TEST_DATABASE_URL: testUrl.toString(),
        FIVE_CONTENT_LIFECYCLE_TEST_DATABASE_URL: testUrl.toString(),
        FIVE_ANALYTICS_TEST_DATABASE_URL: testUrl.toString(),
      },
    );
    // Account suites require the current schema, while legacy fixtures above
    // deliberately run before the append-only library migrations.
    await run(["exec", "node", "apps/backend/scripts/check-user-operations.mjs"], {
      DATABASE_URL: baseUrl.toString(),
    });
    // The production-current suite intentionally leaves historical production rows behind and
    // expects an otherwise empty business database. Give it a separately migrated disposable
    // database so neither it nor the shared repository suites can contaminate the other.
    const productionTestUrl = new URL(baseUrl);
    productionTestUrl.pathname = `/${productionDatabaseName}`;
    await createDisposableDatabase(baseUrl, productionDatabaseName);
    await run(["--filter", "@five/backend", "exec", "node-pg-migrate", "-j", "mts", "up"], {
      DATABASE_URL: productionTestUrl.toString(),
    });
    const productionAuditCount = await emptyAuditMigrationCount(productionTestUrl);
    await run(
      [
        "--filter",
        "@five/backend",
        "exec",
        "node-pg-migrate",
        "-j",
        "mts",
        "down",
        String(productionAuditCount),
      ],
      {
        DATABASE_URL: productionTestUrl.toString(),
      },
    );
    await run(
      [
        "--filter",
        "@five/backend",
        "exec",
        "vitest",
        "run",
        "--no-file-parallelism",
        "src/content-production/postgres-content-production-current.integration.test.ts",
      ],
      {
        FIVE_CONTENT_LIFECYCLE_TEST_DATABASE_URL: productionTestUrl.toString(),
      },
    );
    await dropDisposableDatabase(baseUrl, productionDatabaseName);
    const rebaseTestUrl = new URL(baseUrl);
    rebaseTestUrl.pathname = `/${rebaseDatabaseName}`;
    await createDisposableDatabase(baseUrl, rebaseDatabaseName);
    await run(["--filter", "@five/backend", "exec", "node-pg-migrate", "-j", "mts", "up", "18"], {
      DATABASE_URL: rebaseTestUrl.toString(),
    });
    await run(["--filter", "@five/backend", "exec", "node-pg-migrate", "-j", "mts", "up", "1"], {
      DATABASE_URL: rebaseTestUrl.toString(),
    });
    await run(
      [
        "--filter",
        "@five/backend",
        "exec",
        "vitest",
        "run",
        "--no-file-parallelism",
        "src/content-production/postgres-content-production-rebase.store.integration.test.ts",
      ],
      {
        FIVE_CONTENT_REBASE_TEST_DATABASE_URL: rebaseTestUrl.toString(),
      },
    );
    await dropDisposableDatabase(baseUrl, rebaseDatabaseName);
    await checkOutfitLibrary(baseUrl);
    await checkImageIntake(baseUrl);
    await checkImageInspection(baseUrl);
    await checkDayColorBasis(baseUrl);
    assertNotInterrupted();
    process.stdout.write(
      "Poster, feedback, admin-security, content-lifecycle, daily-image, content-release, content-production-rebase, outfit-library, and anonymous-analytics PostgreSQL integration checks passed in isolated disposable databases.\n",
    );
  } finally {
    await cleanupDisposableDatabase();
  }
}

try {
  await main();
} catch (error) {
  if (receivedSignal === null) {
    throw error;
  }
}
