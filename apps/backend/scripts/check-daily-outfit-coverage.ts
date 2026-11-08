import { mkdir, writeFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";

import { Pool } from "pg";

import { planDailyOutfitCoverage } from "../src/outfit-library/daily-outfit-coverage";
import { outfitHash } from "../src/outfit-library/outfit-library.rules";
import { readOutfitCoverageCatalogue } from "../src/outfit-library/postgres-outfit-coverage.reader";

class ArgumentError extends Error {}

const HELP = `Read-only daily outfit coverage check
Usage: pnpm daily-outfit:coverage --from YYYY-MM-DD --to YYYY-MM-DD [--output FILE]

Both dates are required; the inclusive range is limited to 366 days.
Reads DATABASE_URL in one REPEATABLE READ READ ONLY transaction.
Writes a deterministic JSON report, without database changes or image generation.
Relative output paths resolve from the repository root, including pnpm workspace calls.
Status: complete, insufficient_inventory, or search_incomplete (inventory unknown).
Exit codes: 0 complete, 2 confirmed insufficient inventory, 3 incomplete search, 1 invalid input/read failure.
`;

function dateNumber(value: string): number {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) throw new ArgumentError("日期必须为 YYYY-MM-DD。");
  const instant = Date.parse(`${value}T00:00:00Z`);
  if (!Number.isFinite(instant) || new Date(instant).toISOString().slice(0, 10) !== value)
    throw new ArgumentError("日期必须是有效的公历日期。");
  return instant / 86_400_000;
}

function argumentsValue(args: readonly string[]) {
  const values = new Map<string, string>();
  for (let index = 0; index < args.length; index += 2) {
    const key = args[index];
    const value = args[index + 1];
    if (key === undefined || !["--from", "--to", "--output"].includes(key))
      throw new ArgumentError("只支持 --from、--to 和 --output 参数。");
    if (value === undefined || value.startsWith("--") || values.has(key))
      throw new ArgumentError("参数必须各提供一次并带有值。");
    values.set(key, value);
  }
  const from = values.get("--from");
  const to = values.get("--to");
  if (from === undefined || to === undefined)
    throw new ArgumentError("必须明确提供 --from 和 --to，不能隐式读取系统日期。");
  const first = dateNumber(from);
  const last = dateNumber(to);
  if (last < first || last - first >= 366)
    throw new ArgumentError("日期范围必须正向且不超过 366 天。");
  const dates = Array.from({ length: last - first + 1 }, (_, index) =>
    new Date((first + index) * 86_400_000).toISOString().slice(0, 10),
  );
  return {
    from,
    to,
    dates,
    output: resolve(
      resolve(__dirname, "../../.."),
      values.get("--output") ??
        resolve(__dirname, "../../../output/research/daily-outfit-coverage", `${from}-${to}.json`),
    ),
  };
}

async function main(): Promise<void> {
  const args = process.argv.slice(2);
  if (args.length === 1 && args[0] === "--help") {
    process.stdout.write(HELP);
    return;
  }
  const input = argumentsValue(args);
  const databaseUrl = process.env.DATABASE_URL;
  if (databaseUrl === undefined || databaseUrl.trim().length === 0)
    throw new ArgumentError("只读检查需要 DATABASE_URL。");
  const pool = new Pool({ connectionString: databaseUrl, max: 1 });
  try {
    const catalogue = await readOutfitCoverageCatalogue(pool, input.dates);
    const images = new Map(catalogue.images.map((entry) => [entry.image.assetId, entry]));
    const days = catalogue.days.map((day) => {
      const planned = planDailyOutfitCoverage({
        fortuneDate: day.fortuneDate,
        colorBasisElement: day.colorBasisElement,
        plans: catalogue.plans,
        images: catalogue.images,
        uses: catalogue.uses,
      });
      return {
        fortuneDate: day.fortuneDate,
        colorBasisElement: day.colorBasisElement,
        colorBasisSource: day.colorBasisSource,
        colorBasisDecisionId: day.colorBasisDecisionId,
        complete: planned.complete,
        searchComplete: planned.searchComplete,
        examinedStates: planned.examinedStates,
        channels: planned.channels.map((channel) => ({
          audience: channel.audience,
          selectedCount: channel.selectedCount,
          targetCount: channel.targetCount,
          complete: channel.complete,
          slots: channel.slots.map((slot) => {
            const assetId = slot.selected?.assetId ?? null;
            const image = assetId === null ? undefined : images.get(assetId);
            return {
              imageSlot: slot.imageSlot,
              planVersion: slot.selected?.plan.planVersion ?? null,
              assetId,
              sha256: image?.sha256 ?? null,
              profileRevision: image?.image.profile?.revision ?? null,
              eligibleCount: slot.eligibleCount,
              reasons: slot.reasons,
              blockedByDailyIdentity: slot.blockedByDailyIdentity,
              blockedByFamilyRotation: slot.blockedByFamilyRotation,
            };
          }),
        })),
      };
    });
    const completeDays = days.filter((day) => day.complete).length;
    const unknownDays = days.filter((day) => !day.searchComplete).length;
    const incompleteDays = days.filter((day) => day.searchComplete && !day.complete).length;
    const status =
      unknownDays > 0
        ? "search_incomplete"
        : incompleteDays > 0
          ? "insufficient_inventory"
          : "complete";
    const report = {
      schemaVersion: "daily-outfit-coverage-v1",
      mode: "read_only_snapshot",
      scope:
        "Read-only full-day reallocation assessment with required slots prioritized (weight 10; optional weight 1), including same-day family rotation for new choices. Existing reservations remain evidence; this report does not execute gap filling or preserve fixed draft selections. Stable reservations are preserved separately by production library_reuse mode. Cross-day simulated reservations are not included.",
      from: input.from,
      to: input.to,
      catalogueSha256: outfitHash(catalogue),
      catalogue: {
        plans: catalogue.plans.length,
        images: catalogue.images.length,
        useEvidence: catalogue.uses.length,
      },
      summary: {
        days: days.length,
        completeDays,
        incompleteDays,
        unknownDays,
        selectedSlots: days.reduce(
          (total, day) =>
            total + day.channels.reduce((count, channel) => count + channel.selectedCount, 0),
          0,
        ),
        targetSlots: days.length * 6,
      },
      status,
      complete: completeDays === days.length,
      days,
    };
    await mkdir(dirname(input.output), { recursive: true });
    await writeFile(input.output, `${JSON.stringify(report, null, 2)}\n`, "utf8");
    process.stdout.write(
      `${JSON.stringify({ ...report.summary, status, complete: report.complete, output: input.output })}\n`,
    );
    if (status === "search_incomplete") process.exitCode = 3;
    else if (status === "insufficient_inventory") process.exitCode = 2;
  } finally {
    await pool.end();
  }
}

void main().catch((error: unknown) => {
  if (error instanceof ArgumentError) process.stderr.write(`${error.message}\n${HELP}`);
  else {
    // Driver errors can contain connection details. Keep credentials/URLs out of logs.
    const code =
      error !== null &&
      typeof error === "object" &&
      "code" in error &&
      typeof error.code === "string" &&
      /^[A-Z0-9]{5}$/.test(error.code)
        ? ` (${error.code})`
        : "";
    process.stderr.write(`只读覆盖检查失败${code}；请核对数据库连接、迁移和现有资料契约。\n`);
  }
  process.exitCode = 1;
});
