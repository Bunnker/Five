import { describe, expect, it, vi } from "vitest";

import type { BatchPlan } from "./male-plan-batch-validation";
import {
  completeMalePlanImport,
  reconcileMalePlanImport,
  type MalePlanImportLedger,
} from "./male-plan-import-resume";

const plans: readonly BatchPlan[] = [1, 2].map((index) => ({
  familyId: "male-test-family",
  variantIndex: index,
  dedupeKey: `plan-${index}`,
  templateRef: "template-ref",
  request: { definition: {}, templateVersion: "$template-ref" },
}));
const signatures = new Map([
  ["a".repeat(64), "plan-1"],
  ["b".repeat(64), "plan-2"],
]);

function ledger(): MalePlanImportLedger {
  return {
    batchId: "male-plan-parity-20261031",
    batchSha256: "c".repeat(64),
    templates: {
      "template-ref": { templateId: "template-id", templateVersion: "template-v1", etag: '"1"' },
    },
    plans: {},
  };
}

function remote(index: number) {
  return {
    planVersion: `remote-plan-${index}`,
    signature: (index === 1 ? "a" : "b").repeat(64),
    templateVersion: "template-v1",
  };
}

describe("male plan import reconciliation", () => {
  it("resumes an interrupted run using only the exact ledger-owned remote record", async () => {
    const progress = ledger();
    const persisted: MalePlanImportLedger[] = [];
    const remotePlans: unknown[] = [];
    const listPlans = vi.fn(async () => structuredClone(remotePlans));
    const firstCreate = vi.fn(async (plan: BatchPlan) => {
      if (plan.dedupeKey === "plan-2") throw new Error("connection interrupted");
      const created = remote(1);
      remotePlans.push(created);
      return created;
    });
    await expect(
      completeMalePlanImport(
        plans,
        signatures,
        progress,
        { listPlans, createPlan: firstCreate },
        async () => {
          persisted.push(structuredClone(progress));
        },
      ),
    ).rejects.toThrow("connection interrupted");
    expect(persisted).toHaveLength(1);
    const resumedLedger = persisted[0]!;
    const resumedCreate = vi.fn(async () => {
      const created = remote(2);
      remotePlans.push(created);
      return created;
    });
    await completeMalePlanImport(
      plans,
      signatures,
      resumedLedger,
      { listPlans, createPlan: resumedCreate },
      async () => {},
    );
    expect(resumedCreate).toHaveBeenCalledExactlyOnceWith(
      plans[1],
      "template-v1",
      "male-batch-plan-002-20261031",
    );
    expect(resumedLedger.plans).toEqual({
      "plan-1": { planVersion: "remote-plan-1" },
      "plan-2": { planVersion: "remote-plan-2" },
    });
    expect(listPlans).toHaveBeenCalledTimes(3);
  });

  it("rejects an unfamiliar record with the same signature even beside an owned record", () => {
    const progress = ledger();
    progress.plans["plan-1"] = { planVersion: "remote-plan-1" };
    expect(() =>
      reconcileMalePlanImport(plans, signatures, progress, [
        remote(1),
        { ...remote(1), planVersion: "foreign-plan" },
      ]),
    ).toThrow("conflicts with batch signature");
  });

  it("does not claim a write whose response was lost and was never saved in the ledger", async () => {
    const progress = ledger();
    const remotePlans: unknown[] = [];
    const createPlan = vi.fn(async () => {
      remotePlans.push(remote(1));
      throw new Error("response lost");
    });
    const client = { listPlans: async () => [...remotePlans], createPlan };
    const saveLedger = vi.fn(async () => {});
    await expect(
      completeMalePlanImport(plans, signatures, progress, client, saveLedger),
    ).rejects.toThrow("response lost");
    await expect(
      completeMalePlanImport(plans, signatures, progress, client, saveLedger),
    ).rejects.toThrow("conflicts with batch signature");
    expect(createPlan).toHaveBeenCalledTimes(1);
    expect(saveLedger).not.toHaveBeenCalled();
  });

  it("rejects a completed ledger entry missing remotely", () => {
    const progress = ledger();
    progress.plans["plan-1"] = { planVersion: "remote-plan-1" };
    expect(() => reconcileMalePlanImport(plans, signatures, progress, [])).toThrow(
      "must exist exactly once remotely",
    );
  });

  it.each([{ signature: "d".repeat(64) }, { templateVersion: "wrong-template-version" }])(
    "rejects a completed remote record with stale fields: %j",
    (changed) => {
      const progress = ledger();
      progress.plans["plan-1"] = { planVersion: "remote-plan-1" };
      expect(() =>
        reconcileMalePlanImport(plans, signatures, progress, [{ ...remote(1), ...changed }]),
      ).toThrow("planVersion/signature/templateVersion mismatch");
    },
  );

  it("rejects duplicate remote versions and unknown completed ledger keys", () => {
    const progress = ledger();
    progress.plans["plan-1"] = { planVersion: "remote-plan-1" };
    expect(() =>
      reconcileMalePlanImport(plans, signatures, progress, [remote(1), remote(1)]),
    ).toThrow("must exist exactly once remotely");
    progress.plans["unknown-plan"] = { planVersion: "remote-plan-2" };
    expect(() => reconcileMalePlanImport(plans, signatures, progress, [remote(1)])).toThrow(
      "invalid completed ledger entry",
    );
  });

  it("requires the completed ledger entry to resolve its template version", () => {
    const progress = ledger();
    progress.plans["plan-1"] = { planVersion: "remote-plan-1" };
    delete progress.templates["template-ref"];
    expect(() => reconcileMalePlanImport(plans, signatures, progress, [remote(1)])).toThrow(
      "invalid completed ledger entry",
    );
  });

  it("does not report completion when final API readback omits a successful write", async () => {
    const progress = ledger();
    const listPlans = vi.fn(async () => []);
    const createPlan = vi.fn(async (plan: BatchPlan) => remote(plan.variantIndex));
    const saveLedger = vi.fn(async () => {});
    await expect(
      completeMalePlanImport(plans, signatures, progress, { listPlans, createPlan }, saveLedger),
    ).rejects.toThrow("must exist exactly once remotely");
    expect(listPlans).toHaveBeenCalledTimes(2);
    expect(saveLedger).toHaveBeenCalledTimes(2);
  });

  it("rechecks final API state even when every plan is already in the ledger", async () => {
    const progress = ledger();
    progress.plans["plan-1"] = { planVersion: "remote-plan-1" };
    progress.plans["plan-2"] = { planVersion: "remote-plan-2" };
    const listPlans = vi
      .fn<() => Promise<readonly unknown[]>>()
      .mockResolvedValueOnce([remote(1), remote(2)])
      .mockRejectedValueOnce(new Error("readback unavailable"));
    const createPlan = vi.fn(async () => remote(1));
    await expect(
      completeMalePlanImport(
        plans,
        signatures,
        progress,
        { listPlans, createPlan },
        async () => {},
      ),
    ).rejects.toThrow("readback unavailable");
    expect(createPlan).not.toHaveBeenCalled();
    expect(listPlans).toHaveBeenCalledTimes(2);
  });

  it("does not save a successful POST response with an unexpected template or signature", async () => {
    const progress = ledger();
    const saveLedger = vi.fn(async () => {});
    await expect(
      completeMalePlanImport(
        plans,
        signatures,
        progress,
        {
          listPlans: async () => [],
          createPlan: async () => ({ ...remote(1), templateVersion: "wrong-template-version" }),
        },
        saveLedger,
      ),
    ).rejects.toThrow("planVersion/signature/templateVersion mismatch");
    expect(progress.plans).toEqual({});
    expect(saveLedger).not.toHaveBeenCalled();
  });
});
