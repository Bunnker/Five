import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it, vi } from "vitest";
import { isOutfitSchema } from "../src/outfit-library/outfit-library.validation";
import type { MalePlanImportLedger } from "./male-plan-import-resume";
import {
  executeV2AdminImport,
  v2ImportKey,
  type PreparedV2AdminImport,
} from "./male-plan-v2-admin-import";

const examples = JSON.parse(
  readFileSync(resolve(process.cwd(), "../../docs/api/examples/outfit-library.json"), "utf8"),
) as Record<string, { example: { value: unknown } }>;
const template = examples.template!.example.value;
if (!isOutfitSchema("OutfitTemplate", template)) throw new Error("Invalid template fixture");
const definition = template.workingDefinition;
function setup(withTemplate = true) {
  const batch: PreparedV2AdminImport = {
    batchId: "male-v2-test",
    batchSha256: "c".repeat(64),
    templates: [
      { templateRef: "template-ref", familyId: definition.familyId, request: { definition } },
    ],
    plans: [1, 2].map((i) => ({
      dedupeKey: `plan-${i}`,
      familyId: definition.familyId,
      variantIndex: i,
      templateRef: "template-ref",
      request: { definition: {} },
    })),
    signatures: new Map([
      ["a".repeat(64), "plan-1"],
      ["b".repeat(64), "plan-2"],
    ]),
  };
  const ledger: MalePlanImportLedger = {
    batchId: batch.batchId,
    batchSha256: batch.batchSha256,
    templates: withTemplate
      ? { "template-ref": { templateId: "t1", templateVersion: "tv1", etag: '"1"' } }
      : {},
    plans: {},
  };
  const remote: unknown[] = [];
  const current = {
    templateId: "t1",
    enabled: true,
    selectedVersion: { templateVersion: "tv1", definition },
  };
  const client = {
    createTemplate: vi.fn(async () => ({ value: { templateId: "t1" }, etag: '"1"' })),
    freezeTemplate: vi.fn(async () => ({ value: current, etag: '"2"' })),
    getTemplate: vi.fn(async () => ({ value: current, etag: '"2"' })),
    listPlans: vi.fn(async () => structuredClone(remote)),
    createPlan: vi.fn(
      async (
        plan: PreparedV2AdminImport["plans"][number],
        templateVersion: string,
        _key: string,
      ) => {
        const index = plan.dedupeKey === "plan-1" ? 1 : 2;
        const value = {
          planVersion: `remote-${index}`,
          signature: (index === 1 ? "a" : "b").repeat(64),
          templateVersion,
        };
        remote.push(value);
        return value;
      },
    ),
  };
  return { batch, ledger, client, remote, current };
}

describe("V2 administrator catalogue import", () => {
  it("resumes only owned plans with V2-scoped keys and verifies selected versions", async () => {
    const { batch, ledger, client, remote } = setup();
    ledger.plans["plan-1"] = { planVersion: "remote-1" };
    remote.push({ planVersion: "remote-1", signature: "a".repeat(64), templateVersion: "tv1" });
    await executeV2AdminImport(batch, ledger, client, async () => {});
    expect(client.createTemplate).not.toHaveBeenCalled();
    expect(client.freezeTemplate).not.toHaveBeenCalled();
    expect(client.createPlan).toHaveBeenCalledExactlyOnceWith(
      batch.plans[1],
      "tv1",
      v2ImportKey(batch, "plan", "plan-2"),
    );
    expect(client.getTemplate).toHaveBeenCalledTimes(2);
    expect(Object.keys(ledger.plans)).toHaveLength(2);
    expect(v2ImportKey({ ...batch, batchSha256: "d".repeat(64) }, "plan", "plan-2")).not.toBe(
      v2ImportKey(batch, "plan", "plan-2"),
    );
  });

  it("does not create plans after an operator changes the selected template", async () => {
    const { batch, ledger, client, current } = setup();
    client.getTemplate.mockResolvedValue({
      value: {
        ...current,
        selectedVersion: { ...current.selectedVersion, templateVersion: "operator-v2" },
      },
      etag: '"3"',
    });
    await expect(executeV2AdminImport(batch, ledger, client, async () => {})).rejects.toThrow(
      "current version/availability/definition changed",
    );
    expect(client.createPlan).not.toHaveBeenCalled();
    expect(ledger.plans).toEqual({});
  });

  it("preserves the plan ledger if final availability changes and does not report success", async () => {
    const { batch, ledger, client, current } = setup(false);
    client.getTemplate
      .mockResolvedValueOnce({ value: current, etag: '"2"' })
      .mockResolvedValue({ value: { ...current, enabled: false }, etag: '"3"' });
    const saved: MalePlanImportLedger[] = [];
    await expect(
      executeV2AdminImport(batch, ledger, client, async () => {
        saved.push(structuredClone(ledger));
      }),
    ).rejects.toThrow("current version/availability/definition changed");
    expect(client.freezeTemplate).toHaveBeenCalledExactlyOnceWith(
      "t1",
      '"1"',
      v2ImportKey(batch, "freeze", "template-ref"),
    );
    expect(Object.keys(ledger.plans)).toHaveLength(2);
    expect(Object.keys(saved.at(-1)!.plans)).toHaveLength(2);
  });
});
