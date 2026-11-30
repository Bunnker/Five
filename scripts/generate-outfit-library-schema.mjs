import assert from "node:assert/strict";
import { readFile, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const require = createRequire(import.meta.url);
const tools = createRequire(
  createRequire(require.resolve("@redocly/cli/package.json")).resolve("@redocly/openapi-core"),
);
const yaml = tools("js-yaml");

export async function generateOutfitLibrarySchema(write = false) {
  const contract = yaml.load(await readFile(resolve(root, "docs/api/openapi.yaml"), "utf8"));
  const definitions = {};
  function include(name) {
    if (Object.hasOwn(definitions, name)) return;
    const source = contract.components.schemas[name];
    assert.ok(source, `Unknown contract schema ${name}`);
    definitions[name] = structuredClone(source);
    function visit(value) {
      if (value === null || typeof value !== "object") return;
      if (typeof value.$ref === "string") {
        const prefix = "#/components/schemas/";
        assert.ok(value.$ref.startsWith(prefix));
        const target = value.$ref.slice(prefix.length);
        const [name, ...pointer] = target.split("/");
        value.$ref = `#/$defs/${name}${pointer.length ? `/${pointer.join("/")}` : ""}`;
        include(name);
      }
      for (const child of Object.values(value)) visit(child);
    }
    visit(definitions[name]);
  }
  for (const name of Object.keys(contract.components.schemas).sort()) {
    if (name.includes("Outfit") || name.includes("ColorBasis")) include(name);
  }
  // A selected plan is projected into the existing draft/public shapes. Keep
  // their limits authoritative as well, rather than duplicating DTO validators.
  for (const name of [
    "DailyContentProduction",
    "DayCorrectionWorkingCopy",
    "DayCorrectionCommand",
    "PublicDailyEditCommand",
    "DayCorrectionApplyResult",
    "AdminDayDetail",
    "DailyContentResponse",
    "AdminContentVersion",
    "OpenDayCorrectionRequest",
    "ApplyDayCorrectionRequest",
    "DraftModules",
    "LookDraft",
    "GarmentItem",
    "GenerateDailyContentRequest",
    "RequestImageSlotGenerationRequest",
  ])
    include(name);
  for (const name of Object.keys(contract.components.schemas))
    if (/^(User|AdminUser)/u.test(name)) include(name);
  const schema = {
    $id: "https://five.invalid/outfit-library-contract",
    $schema: "https://json-schema.org/draft/2020-12/schema",
    $defs: Object.fromEntries(Object.entries(definitions).sort(([a], [b]) => a.localeCompare(b))),
  };
  const text = `// Generated from docs/api/openapi.yaml. Do not edit by hand.\nexport const OUTFIT_LIBRARY_SCHEMA = ${JSON.stringify(schema, null, 2)} as const;\n`;
  const path = resolve(root, "packages/api-contract/src/outfit-library-schema.ts");
  if (write) await writeFile(path, text);
  else
    assert.equal(
      await readFile(path, "utf8"),
      text,
      "Run pnpm contract:generate to refresh outfit schemas",
    );
}

if (process.argv.includes("--write")) await generateOutfitLibrarySchema(true);
