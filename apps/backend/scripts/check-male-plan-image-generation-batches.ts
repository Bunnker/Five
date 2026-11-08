import { readFileSync } from "node:fs";
import { resolve } from "node:path";

type Batch = { planRefs: string[]; planCount: number; status: string };
type Queue = { totalPlans: number; batches: Batch[] };
const queue = JSON.parse(
  readFileSync(
    resolve(
      process.cwd(),
      "../../output/research/gender-lifestyle-20261026/male-plan-image-generation-batches-20261101.json",
    ),
    "utf8",
  ),
) as Queue;
const refs = queue.batches.flatMap((batch) => {
  if (batch.planCount !== batch.planRefs.length) throw new Error("batch planCount mismatch");
  return batch.planRefs;
});
if (queue.totalPlans !== 109 || refs.length !== 109 || new Set(refs).size !== refs.length)
  throw new Error("generation queue must cover 109 unique plan refs");
if (queue.batches.some((batch) => batch.status !== "queued_for_chatgpt_pro"))
  throw new Error("unexpected generation queue status");
console.log(
  JSON.stringify({
    mode: "read_only_generation_queue_check",
    batches: queue.batches.length,
    totalPlans: refs.length,
    uniquePlanRefs: new Set(refs).size,
    status: "validated_queued_for_chatgpt_pro",
  }),
);
