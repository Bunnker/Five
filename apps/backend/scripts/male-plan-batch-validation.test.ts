import { readFile } from "node:fs/promises";
import { resolve } from "node:path";

import { describe, expect, it } from "vitest";

import {
  computeBatchSha256,
  validateMalePlanBatch,
  type MalePlanBatch,
} from "./male-plan-batch-validation";

const batchPath = resolve(
  process.cwd(),
  "../../output/research/gender-lifestyle-20261026/male-plan-import-requests-20261031.json",
);

async function readBatch(): Promise<{ text: string; value: MalePlanBatch }> {
  const text = await readFile(batchPath, "utf8");
  return { text, value: JSON.parse(text) as MalePlanBatch };
}

describe("male plan import batch safety gates", () => {
  it("accepts the manifest hash and validates all template references", async () => {
    const { text, value } = await readBatch();
    expect(value.batchSha256).toBe(computeBatchSha256(text));
    const validated = validateMalePlanBatch(value);
    expect(validated.signatures.size).toBe(value.plans.length);
    expect(validated.referencedTemplateRefs.size).toBe(value.templates.length);
  });

  it("rejects a plan that references an unknown template", async () => {
    const { value } = await readBatch();
    const tampered: MalePlanBatch = {
      ...value,
      plans: value.plans.map((plan, index) =>
        index === 0 ? { ...plan, templateRef: "missing-template-ref" } : plan,
      ),
    };
    expect(() => validateMalePlanBatch(tampered)).toThrow("missing template ref");
  });

  it("rejects duplicate physical signatures even when dedupe keys differ", async () => {
    const { value } = await readBatch();
    const source = value.plans[0]!;
    const targetIndex = value.plans.findIndex(
      (plan, index) => index > 0 && plan.templateRef === source.templateRef,
    );
    expect(targetIndex).toBeGreaterThan(0);
    const tampered: MalePlanBatch = {
      ...value,
      plans: value.plans.map((plan, index) =>
        index === targetIndex
          ? {
              ...plan,
              request: {
                ...plan.request,
                definition: structuredClone(source.request.definition),
              },
            }
          : plan,
      ),
    };
    expect(() => validateMalePlanBatch(tampered)).toThrow("duplicate physical outfit signature");
  });
});
