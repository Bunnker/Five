import type { GeneratedImage } from "../content-production/openai-image.generator";
import type { OutfitPlan } from "./outfit-library.types";

export type OutfitGenerationCheckpoint =
  | { kind: "generate" }
  | { kind: "ready"; image: GeneratedImage; generatedAt: string }
  | { kind: "stored"; assetId: string }
  | { kind: "unknown" | "stale" };

export interface OutfitGenerationCheckpoints {
  plan(useId: string): Promise<OutfitPlan | null>;
  begin(input: {
    useId: string;
    jobId: string;
    prompt: string;
    startedAt: string;
  }): Promise<OutfitGenerationCheckpoint>;
  save(input: {
    useId: string;
    jobId: string;
    prompt: string;
    image: GeneratedImage;
    generatedAt: string;
  }): Promise<void>;
  stored(input: { useId: string; jobId: string; assetId: string }): Promise<void>;
  unknown(input: { useId: string; jobId: string }): Promise<void>;
}
