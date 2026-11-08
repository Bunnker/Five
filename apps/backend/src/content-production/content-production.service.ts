import type { components } from "@five/api-contract";
import { createHash, randomUUID } from "node:crypto";

import { CONTENT_LIFECYCLE_IDEMPOTENCY_KEY_PATTERN } from "../content-lifecycle/content-lifecycle.values";
import type { ContentProductionStore, ImageProductionSlot } from "./content-production.store";
import {
  DAILY_IMAGE_SLOTS,
  initialImageSlotProduction,
  type ProductionAudience,
} from "./content-production.status";
import { DeterministicDraftGenerator } from "./deterministic-draft.generator";
import { normalizeProductionAudiences } from "./structured-daily-content.generator";

export type ImagePreparationMode = NonNullable<DailyContentProduction["imagePreparationMode"]>;

export type DailyContentProduction = components["schemas"]["DailyContentProduction"];

export type EnsureDailyContentProductionResult =
  | { readonly kind: "accepted" | "existing"; readonly production: DailyContentProduction }
  | { readonly kind: "idempotency_conflict" }
  | { readonly kind: "invalid_argument" | "protected" };

export type RequestImageSlotGenerationResult =
  | { readonly kind: "accepted" | "existing"; readonly production: DailyContentProduction }
  | { readonly currentRevision: number; readonly kind: "revision_mismatch" }
  | { readonly kind: "idempotency_conflict" | "invalid_argument" | "invalid_state" | "not_found" };

export interface ContentProductionService {
  ensureDay(input: {
    readonly actorId: string;
    readonly audiences?: readonly ProductionAudience[];
    readonly imagePreparationMode?: ImagePreparationMode;
    readonly fortuneDate: string;
    readonly idempotencyKey: string;
    readonly requestId: string;
  }): Promise<EnsureDailyContentProductionResult>;

  list(): Promise<{ readonly items: DailyContentProduction[] }>;

  requestImageSlotGeneration(input: {
    readonly actorId: string;
    readonly draftId: string;
    readonly expectedDraftRevision: number;
    readonly fortuneDate: string;
    readonly idempotencyKey: string;
    readonly audience?: ProductionAudience;
    readonly imageSlot: ImageProductionSlot;
    readonly reason: string;
    readonly requestId: string;
  }): Promise<RequestImageSlotGenerationResult>;
}

export interface ContentProductionClock {
  now(): Date;
}

export interface ContentProductionIdentifiers {
  nextDraftId(): string;
  nextImageJobId(slot: ImageProductionSlot, audience?: ProductionAudience): string;
}

const SYSTEM_CLOCK: ContentProductionClock = { now: () => new Date() };
const SYSTEM_IDENTIFIERS: ContentProductionIdentifiers = {
  nextDraftId: () => `draft-${randomUUID()}`,
  nextImageJobId: () => `image-job-${randomUUID()}`,
};

function requestHash(
  fortuneDate: string,
  audiences: readonly ProductionAudience[] | undefined,
  mode?: ImagePreparationMode,
): string {
  return createHash("sha256")
    .update(
      JSON.stringify({
        fortuneDate,
        ...(mode === undefined ? {} : { imagePreparationMode: mode }),
        ...(audiences === undefined
          ? {}
          : { audiences: audiences.map((audience) => audience.code) }),
      }),
    )
    .digest("hex");
}

function imageGenerationRequestHash(input: {
  readonly draftId: string;
  readonly expectedDraftRevision: number;
  readonly fortuneDate: string;
  readonly imageSlot: ImageProductionSlot;
  readonly audience?: ProductionAudience;
  readonly reason: string;
}): string {
  return createHash("sha256").update(JSON.stringify(input)).digest("hex");
}

export class AutomaticContentProductionService implements ContentProductionService {
  constructor(
    private readonly store: ContentProductionStore,
    private readonly clock: ContentProductionClock = SYSTEM_CLOCK,
    private readonly identifiers: ContentProductionIdentifiers = SYSTEM_IDENTIFIERS,
    private readonly generator = new DeterministicDraftGenerator(),
  ) {}

  async ensureDay(input: {
    readonly actorId: string;
    readonly audiences?: readonly ProductionAudience[];
    readonly imagePreparationMode?: ImagePreparationMode;
    readonly fortuneDate: string;
    readonly idempotencyKey: string;
    readonly requestId: string;
  }): Promise<EnsureDailyContentProductionResult> {
    if (!CONTENT_LIFECYCLE_IDEMPOTENCY_KEY_PATTERN.test(input.idempotencyKey)) {
      return { kind: "invalid_argument" };
    }
    let modules: components["schemas"]["DraftModules"];
    let audiences: readonly ProductionAudience[] | undefined;
    try {
      audiences = normalizeProductionAudiences(input.audiences);
      modules = this.generator.generate(input.fortuneDate, audiences);
    } catch {
      return { kind: "invalid_argument" };
    }
    const library = input.imagePreparationMode === "library_reuse";
    if (
      library &&
      (audiences?.length !== 2 ||
        !audiences.some((a) => a.code === "adult_women") ||
        !audiences.some((a) => a.code === "adult_men"))
    )
      return { kind: "invalid_argument" };
    const updatedAt = this.clock.now().toISOString();
    const channels = audiences ?? [];
    const channelAudience = channels.length === 0 ? [undefined] : channels;
    const draftId = this.identifiers.nextDraftId();
    const production: DailyContentProduction = {
      ...(input.imagePreparationMode === undefined
        ? {}
        : { imagePreparationMode: input.imagePreparationMode }),
      completedImageSlots: 0,
      draftId,
      draftRevision: 1,
      fortuneDate: input.fortuneDate,
      imageSlots: channelAudience.flatMap((audience) =>
        initialImageSlotProduction(updatedAt, audience).map((slot) =>
          library
            ? {
                ...slot,
                attemptLimit: 0,
                canRetry: false,
                status: "failed" as const,
                nextAttemptAt: null,
                lastError: "图库搭配尚待准备。",
              }
            : slot,
        ),
      ),
      lastError: null,
      optionalImageStatus: library ? "failed" : "pending",
      pendingImageSlots: library ? 0 : channelAudience.length * 2,
      requiredGenerationComplete: false,
      requiredImagesReady: false,
      status: library ? "failed" : "generating",
      updatedAt,
    };
    const result = await this.store.ensureGeneratedDay({
      actorId: input.actorId,
      draft: {
        createdAt: updatedAt,
        draftId,
        draftRevision: 1,
        fortuneDate: input.fortuneDate,
        modules,
        state: "draft",
        updatedAt,
      },
      idempotencyKey: input.idempotencyKey,
      imageJobs: library
        ? []
        : channelAudience.flatMap((audience) =>
            DAILY_IMAGE_SLOTS.map((imageSlot) => ({
              ...(audience === undefined ? {} : { audience }),
              fortuneDate: input.fortuneDate,
              imageSlot,
              jobId: this.identifiers.nextImageJobId(imageSlot, audience),
              promptVersion: "five-look-v1",
            })),
          ),
      production,
      requestHash: requestHash(
        input.fortuneDate,
        input.audiences === undefined ? undefined : channels,
        input.imagePreparationMode,
      ),
      requestId: input.requestId,
    });
    if (result.kind === "idempotency_conflict" || result.kind === "protected") return result;
    if (result.kind === "existing") return { kind: "existing", production: result.production };
    return { kind: "accepted", production: result.production ?? production };
  }

  async list(): Promise<{ readonly items: DailyContentProduction[] }> {
    return { items: await this.store.listProductions() };
  }

  async requestImageSlotGeneration(input: {
    readonly actorId: string;
    readonly draftId: string;
    readonly expectedDraftRevision: number;
    readonly fortuneDate: string;
    readonly idempotencyKey: string;
    readonly audience?: ProductionAudience;
    readonly imageSlot: ImageProductionSlot;
    readonly reason: string;
    readonly requestId: string;
  }): Promise<RequestImageSlotGenerationResult> {
    if (
      !CONTENT_LIFECYCLE_IDEMPOTENCY_KEY_PATTERN.test(input.idempotencyKey) ||
      !DAILY_IMAGE_SLOTS.includes(input.imageSlot) ||
      !Number.isSafeInteger(input.expectedDraftRevision) ||
      input.expectedDraftRevision < 1 ||
      input.draftId.length < 1 ||
      input.draftId.length > 80 ||
      input.reason.trim().length < 1 ||
      input.reason.length > 500
    ) {
      return { kind: "invalid_argument" };
    }
    try {
      this.generator.generate(input.fortuneDate);
    } catch {
      return { kind: "invalid_argument" };
    }
    const requestedAt = this.clock.now().toISOString();
    const result = await this.store.requestImageSlotGeneration({
      actorId: input.actorId,
      draftId: input.draftId,
      expectedDraftRevision: input.expectedDraftRevision,
      fortuneDate: input.fortuneDate,
      idempotencyKey: input.idempotencyKey,
      imageJob: {
        ...(input.audience === undefined ? {} : { audience: input.audience }),
        fortuneDate: input.fortuneDate,
        imageSlot: input.imageSlot,
        jobId: this.identifiers.nextImageJobId(input.imageSlot, input.audience),
        promptVersion: "five-look-v1",
      },
      reason: input.reason,
      requestHash: imageGenerationRequestHash({
        draftId: input.draftId,
        expectedDraftRevision: input.expectedDraftRevision,
        fortuneDate: input.fortuneDate,
        imageSlot: input.imageSlot,
        ...(input.audience === undefined ? {} : { audience: input.audience }),
        reason: input.reason,
      }),
      requestId: input.requestId,
      requestedAt,
    });
    if (result.kind === "requested") {
      return { kind: "accepted", production: result.production };
    }
    return result;
  }
}
