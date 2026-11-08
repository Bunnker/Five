import { hasDailyImageCoverage } from "@five/api-contract/runtime";
import type { components } from "@five/api-contract";

import type { DailyContentProduction } from "./content-production.service";

export type DailyImageSlot = components["schemas"]["DailyImageSlot"];
export type DailyImageSlotProduction = DailyContentProduction["imageSlots"][number];
export type DailyImageSlotProductionStatus =
  components["schemas"]["DailyImageSlotProductionStatus"];
export type ProductionAudience = components["schemas"]["Audience"];

export const AUTOMATIC_IMAGE_ATTEMPTS_PER_CYCLE = 3;

export const DAILY_IMAGE_SLOTS = [
  "required_primary",
  "required_alternative",
  "optional",
] as const satisfies readonly DailyImageSlot[];

export const REQUIRED_IMAGE_SLOTS = [
  "required_primary",
  "required_alternative",
] as const satisfies readonly DailyImageSlot[];

const INVALID_IMAGE_SLOT_PROJECTION =
  "Content production image slot projection must contain each daily image slot exactly once";
const LEGACY_AUDIENCE_KEY = "__legacy__";

type SlotGroup = {
  readonly audience: ProductionAudience | undefined;
  readonly slots: DailyImageSlotProduction[];
};

function groupKey(slot: DailyImageSlotProduction): string {
  return slot.audience?.code ?? LEGACY_AUDIENCE_KEY;
}

function groupSlots(slots: readonly DailyImageSlotProduction[]): SlotGroup[] {
  const groups = new Map<string, SlotGroup>();
  for (const slot of slots) {
    const key = groupKey(slot);
    const existing = groups.get(key);
    if (existing === undefined) {
      groups.set(key, {
        audience: slot.audience,
        slots: [slot],
      });
    } else {
      existing.slots.push(slot);
    }
  }
  return [...groups.values()];
}

function requireIndexedImageSlot(
  imageSlotsByName: ReadonlyMap<DailyImageSlot, DailyImageSlotProduction>,
  imageSlot: DailyImageSlot,
): DailyImageSlotProduction {
  const slot = imageSlotsByName.get(imageSlot);
  if (slot === undefined) throw new Error(INVALID_IMAGE_SLOT_PROJECTION);
  return slot;
}

export function initialImageSlotProduction(
  availableAt: string,
  audience?: ProductionAudience,
): DailyContentProduction["imageSlots"] {
  return [
    {
      attemptLimit: AUTOMATIC_IMAGE_ATTEMPTS_PER_CYCLE,
      attempts: 0,
      canRetry: false,
      deliveryReady: false,
      imageSlot: "required_primary",
      lastError: null,
      nextAttemptAt: availableAt,
      status: "pending",
      ...(audience === undefined ? {} : { audience }),
    },
    {
      attemptLimit: AUTOMATIC_IMAGE_ATTEMPTS_PER_CYCLE,
      attempts: 0,
      canRetry: false,
      deliveryReady: false,
      imageSlot: "required_alternative",
      lastError: null,
      nextAttemptAt: availableAt,
      status: "pending",
      ...(audience === undefined ? {} : { audience }),
    },
    {
      attemptLimit: AUTOMATIC_IMAGE_ATTEMPTS_PER_CYCLE,
      attempts: 0,
      canRetry: false,
      deliveryReady: false,
      imageSlot: "optional",
      lastError: null,
      nextAttemptAt: availableAt,
      status: "pending",
      ...(audience === undefined ? {} : { audience }),
    },
  ];
}

export function projectImageSlotProduction(
  production: DailyContentProduction,
  imageSlots: DailyContentProduction["imageSlots"],
  updatedAt: string,
  draftRevision = production.draftRevision,
): DailyContentProduction {
  const channelized = imageSlots.some((slot) => slot.audience !== undefined);
  if (
    (channelized && imageSlots.some((slot) => slot.audience === undefined)) ||
    imageSlots.length > 6
  ) {
    throw new Error(INVALID_IMAGE_SLOT_PROJECTION);
  }
  const groups = groupSlots(imageSlots);
  if (groups.length > 2) {
    throw new Error(INVALID_IMAGE_SLOT_PROJECTION);
  }
  const projectedGroups = groups.map((group) => {
    const imageSlotsByName = new Map<DailyImageSlot, DailyImageSlotProduction>();
    for (const slot of group.slots) {
      if (imageSlotsByName.has(slot.imageSlot)) {
        throw new Error(INVALID_IMAGE_SLOT_PROJECTION);
      }
      imageSlotsByName.set(slot.imageSlot, slot);
    }
    if (
      imageSlotsByName.size !== DAILY_IMAGE_SLOTS.length ||
      DAILY_IMAGE_SLOTS.some((imageSlot) => !imageSlotsByName.has(imageSlot))
    ) {
      throw new Error(INVALID_IMAGE_SLOT_PROJECTION);
    }
    const required = REQUIRED_IMAGE_SLOTS.map((imageSlot) =>
      requireIndexedImageSlot(imageSlotsByName, imageSlot),
    );
    const optional = requireIndexedImageSlot(imageSlotsByName, "optional");
    return {
      audience: group.audience,
      optional,
      orderedImageSlots: DAILY_IMAGE_SLOTS.map((imageSlot) =>
        requireIndexedImageSlot(imageSlotsByName, imageSlot),
      ),
      required,
    };
  });
  const required = projectedGroups.flatMap((group) => group.required);
  const optionalStatuses = projectedGroups.map((group) => group.optional.status);
  const optionalImageStatus =
    optionalStatuses.length === 1
      ? optionalStatuses[0]!
      : optionalStatuses.every((status) => status === "ready")
        ? "ready"
        : optionalStatuses.some((status) => status === "pending")
          ? "pending"
          : optionalStatuses.some((status) => status === "not_requested")
            ? "not_requested"
            : "failed";
  const orderedImageSlots = projectedGroups.flatMap(
    (group) => group.orderedImageSlots,
  ) as DailyContentProduction["imageSlots"];
  const library = production.imagePreparationMode === "library_reuse";
  const requiredGenerationComplete = !library && required.every((slot) => slot.status === "ready");
  const requiredGenerationFailed = required.some((slot) => slot.status === "failed");
  const requiredImagesReady = library
    ? projectedGroups.every((group) =>
        hasDailyImageCoverage(
          group.orderedImageSlots
            .filter((slot) => slot.deliveryReady)
            .map((slot) => slot.imageSlot),
        ),
      )
    : required.every((slot) => slot.deliveryReady);
  const requiredDeliveryError = required.some(
    (slot) => !slot.deliveryReady && slot.lastError !== null,
  );
  return {
    ...production,
    completedImageSlots: library ? 0 : required.filter((slot) => slot.status === "ready").length,
    draftRevision,
    imageSlots: orderedImageSlots,
    lastError: requiredImagesReady
      ? null
      : (required.find((slot) => !slot.deliveryReady && slot.lastError !== null)?.lastError ??
        null),
    optionalImageStatus,
    pendingImageSlots: library ? 0 : required.filter((slot) => slot.status === "pending").length,
    requiredGenerationComplete,
    requiredImagesReady,
    status: requiredImagesReady
      ? "awaiting_review"
      : requiredGenerationFailed || requiredDeliveryError
        ? "failed"
        : "generating",
    updatedAt,
  };
}
