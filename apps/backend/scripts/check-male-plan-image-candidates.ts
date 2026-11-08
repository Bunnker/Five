import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

import {
  validateCandidateImages,
  type CandidateManifest,
  type GenerationQueue,
  type PromptPack,
} from "./male-plan-image-candidates.validation";

const manifestDir = resolve(
  process.cwd(),
  "../../output/imagegen/male-plan-image-candidates-20261101",
);
const researchDir = resolve(process.cwd(), "../../output/research/gender-lifestyle-20261026");
const promptBytes = readFileSync(resolve(researchDir, "male-plan-image-prompts-20261101.json"));
const result = validateCandidateImages({
  manifest: JSON.parse(
    readFileSync(resolve(manifestDir, "manifest.json"), "utf8"),
  ) as CandidateManifest,
  promptPack: JSON.parse(promptBytes.toString("utf8")) as PromptPack,
  sourcePromptPackSha256: createHash("sha256").update(promptBytes).digest("hex"),
  queue: JSON.parse(
    readFileSync(resolve(researchDir, "male-plan-image-generation-batches-20261101.json"), "utf8"),
  ) as GenerationQueue,
  readImage: (file) => readFileSync(resolve(manifestDir, file)),
});
console.log(
  JSON.stringify({ mode: "read_only_exact_plan_image_candidate_check", ...result }, null, 2),
);
if (result.errors.length > 0) process.exitCode = 1;
