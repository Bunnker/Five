import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const require = createRequire(import.meta.url);
// Reuse the pinned contract toolchain's schema validator; these modules are never
// imported by HTTP, Worker, or browser runtime code.
const cliRequire = createRequire(require.resolve("@redocly/cli/package.json"));
const schemaRequire = createRequire(cliRequire.resolve("@redocly/openapi-core"));
const yaml = schemaRequire("js-yaml");
const Ajv2020 = schemaRequire("ajv/dist/2020").default;
const addFormats = schemaRequire("ajv-formats");

export async function checkOutfitLibraryContract() {
  const document = yaml.load(await readFile(resolve(root, "docs/api/openapi.yaml"), "utf8"));
  const fixtures = JSON.parse(
    await readFile(resolve(root, "docs/api/examples/outfit-library.json"), "utf8"),
  );
  const validator = new Ajv2020({ allErrors: true, strict: false });
  addFormats(validator);
  const schemaId = "https://five.invalid/contract-schema";
  validator.addSchema({ $id: schemaId, components: { schemas: document.components.schemas } });
  const validate = (schema, value) => {
    const check = validator.compile({ $ref: `${schemaId}#/components/schemas/${schema}` });
    const valid = check(value);
    return { valid, errors: check.errors };
  };

  for (const [name, fixture] of Object.entries(fixtures)) {
    const result = validate(fixture.schema, fixture.example.value);
    assert.equal(result.valid, true, `${name}: ${JSON.stringify(result.errors)}`);
  }

  // Older use records omit audience; adding a channel must preserve the same
  // use contract and must still require the complete domain audience object.
  assert.equal(document.components.schemas.DailyOutfitUse.required.includes("audience"), false);
  for (const audience of [
    { code: "adult_women", label: "成年女性" },
    { code: "adult_men", label: "成年男性" },
  ]) {
    for (const name of ["use", "legacyUse"]) {
      const value = { ...structuredClone(fixtures[name].example.value), audience };
      const result = validate("DailyOutfitUse", value);
      assert.equal(result.valid, true, `channelized ${name}: ${JSON.stringify(result.errors)}`);
    }
  }

  let rejectedCases = 0;
  const rejects = (name, mutate) => {
    const fixture = fixtures[name];
    const value = structuredClone(fixture.example.value);
    mutate(value);
    assert.equal(validate(fixture.schema, value).valid, false, `${name} accepted invalid input`);
    rejectedCases += 1;
  };
  rejects("templateCreate", (value) => value.definition.applicableMonths.push(13));
  rejects("templateCreate", (value) => value.definition.applicableMonths.push(3));
  rejects("templateCreate", (value) => delete value.definition.parts[0].wearingMethod);
  rejects("templateCreate", (value) => (value.definition.parts[0].colorRole = "lucky"));
  rejects("templateCreate", (value) => (value.definition.birthDate = "1990-01-01"));
  rejects("template", (value) => (value.revision = 0));
  rejects("profileSave", (value) => (value.definition.planVersions = []));
  rejects("unclassified", (value) => (value.reuseEligibility.eligible = true));
  rejects("profile", (value) => (value.profile = null));
  rejects("selectReuse", (value) => (value.allowRecentReuse = "true"));
  rejects("selectReuse", (value) => (value.bypassSafety = true));
  rejects("use", (value) => (value.planVersion = null));
  rejects("use", (value) => (value.profileRevision = null));
  rejects("use", (value) => (value.status = "published"));
  rejects("use", (value) => (value.audience = { code: "adult_men" }));
  rejects("use", (value) => (value.audience = null));
  rejects("legacyUse", (value) => (value.planVersion = "fabricated-plan"));
  rejects("generationSelectionResult", (value) => (value.use.assetId = "not-generated-yet"));

  rejects("imageUploadMetadata", (value) => (value.sourceType = "unknown"));
  rejects("imageUploadNew", (value) => (value.reused = "false"));
  rejects("imageUploadNew", (value) => (value.fortuneDate = "2026-09-18"));

  rejects("inspectionPartial", (value) => (value.checks.aiLabelCompliance = "approved"));
  rejects("inspectionPartial", (value) => (value.rightsStatus = "cleared"));
  rejects("inspectionPartial", (value) => (value.reviewStatus = "approved"));

  let productionExamples = 0;
  for (const [path, name] of [
    ["/admin/api/v1/daily-content-productions", "GenerateDailyContentRequest"],
    [
      "/admin/api/v1/daily-content-productions/{fortuneDate}/drafts/{draftId}/image-slots/{imageSlot}/regenerate",
      "RequestImageSlotGenerationRequest",
    ],
  ]) {
    const examples = document.paths[path].post.requestBody.content["application/json"].examples;
    for (const example of Object.values(examples)) {
      const result = validate(name, example.value);
      assert.equal(result.valid, true, `${name} example: ${JSON.stringify(result.errors)}`);
      productionExamples += 1;
    }
  }
  for (const code of ["unknown", "men", "adult_unisex", "adult_general"]) {
    const audience = { code, label: "请求频道" };
    assert.equal(
      validate("GenerateDailyContentRequest", { fortuneDate: "2026-08-02", audiences: [audience] })
        .valid,
      false,
    );
    assert.equal(
      validate("RequestImageSlotGenerationRequest", { reason: "重试所选图片", audience }).valid,
      false,
    );
  }
  const preview = JSON.parse(
    await readFile(resolve(root, "docs/api/examples/admin-draft-preview.json"), "utf8"),
  );
  const singleChannel = structuredClone(preview.draft.modules);
  singleChannel.audience_channels = [
    {
      audience: { code: "adult_women", label: "成年女性" },
      copy_and_formula: singleChannel.copy_and_formula,
      visual_and_rights: singleChannel.visual_and_rights,
    },
  ];
  const singleChannelResult = validate("DraftModules", singleChannel);
  assert.equal(
    singleChannelResult.valid,
    true,
    `single channel draft: ${JSON.stringify(singleChannelResult.errors)}`,
  );
  assert.equal(validate("DraftModules", { ...singleChannel, audience_channels: [] }).valid, false);
  const pendingVisual = {
    assetManifestVersion: "pending-channel-selection-v1",
    assets: [],
    looks: [],
    rightsRecords: [],
  };
  const pendingDraft = structuredClone(singleChannel);
  pendingDraft.audience_channels[0].visual_and_rights = pendingVisual;
  assert.equal(validate("DraftModules", pendingDraft).valid, true);
  assert.equal(validate("VisualAndRightsModule", pendingVisual).valid, false);
  for (const field of ["assets", "looks", "rightsRecords"]) {
    const halfFilled = structuredClone(pendingDraft);
    halfFilled.audience_channels[0].visual_and_rights[field] = [
      singleChannel.visual_and_rights[field][0],
    ];
    assert.equal(
      validate("DraftModules", halfFilled).valid,
      false,
      `partly filled pending ${field} accepted`,
    );
  }
  const arbitraryManifest = structuredClone(pendingDraft);
  arbitraryManifest.audience_channels[0].visual_and_rights.assetManifestVersion =
    "arbitrary-empty-visual";
  assert.equal(validate("DraftModules", arbitraryManifest).valid, false);

  const selectionPath =
    document.paths["/admin/api/v1/day-corrections/{correctionId}/outfits/{imageSlot}"];
  const selectionExample =
    selectionPath.get.responses[200].content["application/json"].examples.menChannel.value;
  const selectRequestExample =
    selectionPath.put.requestBody.content["application/json"].examples.menChannel.value;
  assert.equal(validate("DayOutfitSelection", selectionExample).valid, true);
  assert.equal(validate("SelectDayOutfitRequest", selectRequestExample).valid, true);
  assert.ok(
    selectionPath.get.parameters.some(
      (parameter) => parameter.$ref === "#/components/parameters/OutfitSelectionAudience",
    ),
  );
  assert.equal(document.components.parameters.OutfitSelectionAudience.required, false);
  for (const code of ["adult_women", "adult_men"]) {
    const audience = { code, label: "请求频道" };
    assert.equal(validate("ProductionChannelAudienceCode", code).valid, true);
    assert.equal(
      validate("SelectDayOutfitRequest", { ...selectRequestExample, audience }).valid,
      true,
    );
    assert.equal(validate("DayOutfitSelection", { ...selectionExample, audience }).valid, true);
  }
  for (const code of ["unknown", "men", "all", "adult_unisex", "adult_general"]) {
    const audience = { code, label: "请求频道" };
    assert.equal(validate("ProductionChannelAudienceCode", code).valid, false);
    assert.equal(
      validate("SelectDayOutfitRequest", { ...selectRequestExample, audience }).valid,
      false,
    );
    assert.equal(validate("DayOutfitSelection", { ...selectionExample, audience }).valid, false);
  }
  assert.equal(
    validate("SelectDayOutfitRequest", { ...selectRequestExample, audience: null }).valid,
    false,
  );

  const publicLook = document.components.schemas.PublicLook.properties;
  for (const field of ["planVersion", "templateVersion", "profileRevision", "reservedDates"]) {
    assert.equal(Object.hasOwn(publicLook, field), false, `PublicLook leaks ${field}`);
  }
  let operationCount = 0;
  for (const path of Object.values(document.paths)) {
    for (const [method, operation] of Object.entries(path)) {
      if (!operation.tags?.includes("Admin outfit library")) continue;
      operationCount += 1;
      assert.deepEqual(operation.security, [{ AdminSession: [] }]);
      if (method !== "get") {
        const names = operation.parameters.map((parameter) => parameter.$ref?.split("/").at(-1));
        assert.ok(names.includes("XCsrfToken"));
        assert.ok(names.includes("IdempotencyKey"));
        if (!operation.responses[201]) {
          assert.ok(names.includes("IfMatch"));
          assert.ok(operation.responses[412] && operation.responses[428]);
        }
      }
      for (const status of [200, 201, 202]) {
        const success = operation.responses[status];
        if (!success) continue;
        assert.equal(
          success.headers["Cache-Control"].$ref,
          "#/components/headers/NoStoreCacheControl",
        );
        assert.ok(success.content["application/json"].examples);
      }
    }
  }
  assert.equal(operationCount, 18);
  process.stdout.write(
    `Outfit library contract: ${Object.keys(fixtures).length} examples, ${rejectedCases} rejected inputs, and ${operationCount} protected operations passed.\n`,
  );
  process.stdout.write(
    `Production channel contract: ${productionExamples} request examples, 8 unsupported-channel rejections, single-channel drafts, and fixed pending visual guards passed.\n`,
  );
  process.stdout.write(
    "Outfit selection channel contract: explicit query/body/response audiences and legacy omissions passed.\n",
  );
}
