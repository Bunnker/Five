import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";

type Entry = {
  readonly sampleId: string;
  readonly familyId: string;
  readonly file: string;
  readonly sha256: string;
  readonly width: number;
  readonly height: number;
  readonly declaredModel: string;
  readonly sourceType: string;
  readonly reviewStatus: string;
  readonly rightsStatus: string;
  readonly aiLabelStatus: string;
  readonly formalGalleryImported: boolean;
};

type Manifest = {
  readonly batchId: string;
  readonly status: string;
  readonly entries: readonly Entry[];
  readonly pendingFamilySamples: number;
};

function pngDimensions(bytes: Buffer): { width: number; height: number } | null {
  if (bytes.length < 24 || bytes.subarray(0, 8).toString("hex") !== "89504e470d0a1a0a") return null;
  return { width: bytes.readUInt32BE(16), height: bytes.readUInt32BE(20) };
}

async function main(): Promise<void> {
  const manifestPath =
    process.argv[2] ??
    resolve(process.cwd(), "../../output/imagegen/male-family-samples-20261031/manifest.json");
  const manifest = JSON.parse(await readFile(manifestPath, "utf8")) as Manifest;
  if (manifest.batchId !== "male-family-samples-20261031")
    throw new Error("unexpected sample batchId");
  const familyIds = new Set<string>();
  const sampleIds = new Set<string>();
  const errors: string[] = [];
  for (const entry of manifest.entries) {
    if (familyIds.has(entry.familyId)) errors.push(`duplicate familyId: ${entry.familyId}`);
    if (sampleIds.has(entry.sampleId)) errors.push(`duplicate sampleId: ${entry.sampleId}`);
    familyIds.add(entry.familyId);
    sampleIds.add(entry.sampleId);
    const path = resolve(resolve(manifestPath, ".."), entry.file);
    let bytes: Buffer;
    try {
      bytes = await readFile(path);
    } catch {
      errors.push(`missing file: ${entry.file}`);
      continue;
    }
    const dimensions = pngDimensions(bytes);
    const sha256 = createHash("sha256").update(bytes).digest("hex");
    if (sha256 !== entry.sha256) errors.push(`sha256 mismatch: ${entry.file}`);
    if (dimensions === null || dimensions.width !== 1024 || dimensions.height !== 1536)
      errors.push(`dimensions mismatch: ${entry.file}`);
    if (entry.width !== 1024 || entry.height !== 1536)
      errors.push(`metadata dimensions mismatch: ${entry.file}`);
    if (entry.declaredModel !== "ChatGPT web Pro") errors.push(`unexpected model: ${entry.file}`);
    if (entry.sourceType !== "ai_generated") errors.push(`unexpected source type: ${entry.file}`);
    if (
      entry.reviewStatus !== "pending" ||
      entry.rightsStatus !== "pending" ||
      entry.aiLabelStatus !== "pending" ||
      entry.formalGalleryImported !== false
    )
      errors.push(`formal gallery state is not pending: ${entry.file}`);
  }
  if (errors.length > 0) throw new Error(errors.join("\n"));
  process.stdout.write(
    `${JSON.stringify({
      mode: "read_only_sample_manifest_check",
      entries: manifest.entries.length,
      familyCount: familyIds.size,
      pendingFamilySamples: manifest.pendingFamilySamples,
      status: "validated_local_candidates",
    })}\n`,
  );
}

void main().catch((error: unknown) => {
  process.stderr.write(`${error instanceof Error ? error.message : String(error)}\n`);
  process.exitCode = 1;
});
