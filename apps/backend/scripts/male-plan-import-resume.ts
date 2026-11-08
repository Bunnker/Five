import type { BatchPlan } from "./male-plan-batch-validation";

export interface MalePlanImportLedger {
  readonly batchId: string;
  readonly batchSha256: string;
  readonly templates: Record<string, { templateId: string; templateVersion: string; etag: string }>;
  readonly plans: Record<string, { planVersion: string }>;
}

export function property(value: unknown, key: string): unknown {
  return typeof value === "object" && value !== null && key in value
    ? (value as Record<string, unknown>)[key]
    : undefined;
}

function assertPlanMatches(
  value: unknown,
  dedupeKey: string,
  planVersion: string,
  signature: string,
  templateVersion: string,
): void {
  if (
    property(value, "planVersion") !== planVersion ||
    property(value, "signature") !== signature ||
    property(value, "templateVersion") !== templateVersion
  )
    throw new Error(`plan ${dedupeKey} remote planVersion/signature/templateVersion mismatch`);
}

/** A matching signature alone cannot establish ownership after a lost write response. */
export function reconcileMalePlanImport(
  plans: readonly BatchPlan[],
  signatures: ReadonlyMap<string, string>,
  ledger: MalePlanImportLedger,
  remotePlans: readonly unknown[],
  requireComplete = false,
): ReadonlySet<string> {
  const expectedSignatures = new Map([...signatures].map(([signature, key]) => [key, signature]));
  const plansByKey = new Map(plans.map((plan) => [plan.dedupeKey, plan]));
  const completed = new Set<string>();
  for (const [dedupeKey, entry] of Object.entries(ledger.plans)) {
    const plan = plansByKey.get(dedupeKey);
    const signature = expectedSignatures.get(dedupeKey);
    const templateVersion = plan && ledger.templates[plan.templateRef]?.templateVersion;
    if (
      plan === undefined ||
      signature === undefined ||
      typeof templateVersion !== "string" ||
      templateVersion.length === 0 ||
      typeof entry?.planVersion !== "string" ||
      entry.planVersion.length === 0
    )
      throw new Error(`invalid completed ledger entry for plan ${dedupeKey}`);
    const matches = remotePlans.filter(
      (remote) => property(remote, "planVersion") === entry.planVersion,
    );
    if (matches.length !== 1)
      throw new Error(`plan ${dedupeKey} ledger version must exist exactly once remotely`);
    assertPlanMatches(matches[0], dedupeKey, entry.planVersion, signature, templateVersion);
    completed.add(dedupeKey);
  }
  for (const remote of remotePlans) {
    const signature = property(remote, "signature");
    if (typeof signature !== "string") continue;
    const dedupeKey = signatures.get(signature);
    if (dedupeKey === undefined) continue;
    const entry = ledger.plans[dedupeKey];
    if (!completed.has(dedupeKey) || property(remote, "planVersion") !== entry?.planVersion)
      throw new Error(
        `remote outfit plan conflicts with batch signature for ${dedupeKey}; reconcile before --execute`,
      );
  }
  if (requireComplete && plans.some((plan) => !completed.has(plan.dedupeKey)))
    throw new Error("final outfit plan readback is incomplete");
  return completed;
}

interface PlanImportClient {
  listPlans(): Promise<readonly unknown[]>;
  createPlan(item: BatchPlan, templateVersion: string, key: string): Promise<unknown>;
}

export async function completeMalePlanImport(
  plans: readonly BatchPlan[],
  signatures: ReadonlyMap<string, string>,
  ledger: MalePlanImportLedger,
  client: PlanImportClient,
  saveLedger: () => Promise<void>,
  planIdempotencyKey: (plan: BatchPlan, index: number) => string = (_plan, index) =>
    `male-batch-plan-${String(index + 1).padStart(3, "0")}-20261031`,
): Promise<void> {
  const completed = reconcileMalePlanImport(plans, signatures, ledger, await client.listPlans());
  const expectedSignatures = new Map([...signatures].map(([signature, key]) => [key, signature]));
  for (const [index, plan] of plans.entries()) {
    if (completed.has(plan.dedupeKey)) continue;
    const template = ledger.templates[plan.templateRef];
    const signature = expectedSignatures.get(plan.dedupeKey);
    if (template === undefined || signature === undefined)
      throw new Error(`no resolved template/signature for ${plan.dedupeKey}`);
    const created = await client.createPlan(
      plan,
      template.templateVersion,
      planIdempotencyKey(plan, index),
    );
    const planVersion = property(created, "planVersion");
    if (typeof planVersion !== "string" || planVersion.length === 0)
      throw new Error(`plan ${plan.dedupeKey} response has no planVersion`);
    assertPlanMatches(created, plan.dedupeKey, planVersion, signature, template.templateVersion);
    ledger.plans[plan.dedupeKey] = { planVersion };
    await saveLedger();
  }
  // A successful POST is not evidence that the persisted collection is complete.
  reconcileMalePlanImport(plans, signatures, ledger, await client.listPlans(), true);
}
