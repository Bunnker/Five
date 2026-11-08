import type { components, operations } from "@five/api-contract";
import { isOutfitSchema } from "@five/api-contract/outfit-library";

import { describeAdminApiError, requestJson, type AdminApiError } from "../admin-api";

export type Template = components["schemas"]["OutfitTemplate"];
export type TemplateDefinition = components["schemas"]["OutfitTemplateDefinition"];
export type TemplatePart = components["schemas"]["OutfitTemplatePart"];
export type Plan = components["schemas"]["OutfitPlan"];
export type PlanDefinition = components["schemas"]["OutfitPlanDefinition"];
export type PlanPart = components["schemas"]["OutfitPlanPart"];
export type ImageProfile = components["schemas"]["OutfitImageProfile"];
export type ImageDefinition = components["schemas"]["OutfitImageProfileDefinition"];
export type Use = components["schemas"]["DailyOutfitUse"];
export type DaySelection = components["schemas"]["DayOutfitSelection"];
export type OutfitAudience = components["schemas"]["ProductionChannelAudience"];
export type SelectionCandidate = components["schemas"]["OutfitSelectionCandidate"];
type Filters = Record<string, string | number | boolean | undefined>;
export type WriteOptions = { csrfToken: string; key: string; etag?: string };

function path(resource: string, filters: Filters = {}): string {
  const query = new URLSearchParams();
  for (const [name, value] of Object.entries(filters))
    if (value !== undefined && value !== "") query.set(name, String(value));
  return `/admin/api/v1/${resource}${query.size ? `?${query}` : ""}`;
}

function write(method: string, payload: unknown, options: WriteOptions): RequestInit {
  return {
    method,
    body: JSON.stringify(payload),
    headers: {
      "Content-Type": "application/json",
      "X-CSRF-Token": options.csrfToken,
      "Idempotency-Key": options.key,
      ...(options.etag ? { "If-Match": options.etag } : {}),
    },
  };
}

export const outfitLibraryApi = {
  inspections: (assetId: string, filters: Filters = {}) =>
    requestJson(
      path(`outfit-images/${encodeURIComponent(assetId)}/inspections`, filters),
      { method: "GET" },
      200,
      (value): value is components["schemas"]["OutfitImageInspectionHistory"] =>
        isOutfitSchema("OutfitImageInspectionHistory", value),
      { opaqueEtag: true },
    ),
  appendInspection: (
    assetId: string,
    review: components["schemas"]["OutfitImageInspectionRequest"],
    options: WriteOptions,
  ) =>
    requestJson(
      path(`outfit-images/${encodeURIComponent(assetId)}/inspections`),
      write("POST", review, options),
      200,
      (value): value is components["schemas"]["OutfitImageInspection"] =>
        isOutfitSchema("OutfitImageInspection", value),
      { opaqueEtag: true },
    ),
  uploadImage: (
    file: File,
    metadata: components["schemas"]["ImageAssetUploadMetadata"],
    options: WriteOptions,
  ) => {
    const body = new FormData();
    body.set("file", file);
    body.set("metadata", JSON.stringify(metadata));
    return requestJson(
      path("outfit-images"),
      {
        method: "POST",
        body,
        headers: { "X-CSRF-Token": options.csrfToken, "Idempotency-Key": options.key },
      },
      [200, 201],
      (value): value is components["schemas"]["OutfitImageUploadResult"] =>
        isOutfitSchema("OutfitImageUploadResult", value),
    );
  },
  daySelection: (
    correctionId: string,
    imageSlot: components["schemas"]["DailyImageSlot"],
    filters: NonNullable<operations["getDayOutfitSelection"]["parameters"]["query"]> = {},
  ) =>
    requestJson(
      path(`day-corrections/${encodeURIComponent(correctionId)}/outfits/${imageSlot}`, filters),
      { method: "GET" },
      200,
      (value): value is DaySelection => isOutfitSchema("DayOutfitSelection", value),
      { opaqueEtag: true },
    ),
  selectDay: (
    correctionId: string,
    imageSlot: components["schemas"]["DailyImageSlot"],
    payload: components["schemas"]["SelectDayOutfitRequest"],
    options: WriteOptions,
  ) =>
    requestJson(
      path(`day-corrections/${encodeURIComponent(correctionId)}/outfits/${imageSlot}`),
      write("PUT", payload, options),
      payload.assetId === null ? 202 : 200,
      (value): value is components["schemas"]["DayOutfitSelectionResult"] =>
        isOutfitSchema("DayOutfitSelectionResult", value),
      { opaqueEtag: true },
    ),
  templates: (filters: Filters = {}) =>
    requestJson(
      path("outfit-templates", filters),
      { method: "GET" },
      200,
      (value): value is components["schemas"]["OutfitTemplatePage"] =>
        isOutfitSchema("OutfitTemplatePage", value),
    ),
  template: (id: string) =>
    requestJson(
      path(`outfit-templates/${encodeURIComponent(id)}`),
      { method: "GET" },
      200,
      (value): value is Template => isOutfitSchema("OutfitTemplate", value),
      { opaqueEtag: true },
    ),
  createTemplate: (definition: TemplateDefinition, reason: string, options: WriteOptions) =>
    requestJson(
      path("outfit-templates"),
      write("POST", { definition, reason }, options),
      201,
      (value): value is Template => isOutfitSchema("OutfitTemplate", value),
      { opaqueEtag: true },
    ),
  saveTemplate: (
    id: string,
    definition: TemplateDefinition,
    reason: string,
    options: WriteOptions,
  ) =>
    requestJson(
      path(`outfit-templates/${encodeURIComponent(id)}`),
      write("PUT", { definition, reason }, options),
      200,
      (value): value is Template => isOutfitSchema("OutfitTemplate", value),
      { opaqueEtag: true },
    ),
  freezeTemplate: (id: string, enabled: boolean, reason: string, options: WriteOptions) =>
    requestJson(
      path(`outfit-templates/${encodeURIComponent(id)}/versions`),
      write("POST", { enabled, reason }, options),
      200,
      (value): value is Template => isOutfitSchema("OutfitTemplate", value),
      { opaqueEtag: true },
    ),
  availability: (id: string, enabled: boolean, reason: string, options: WriteOptions) =>
    requestJson(
      path(`outfit-templates/${encodeURIComponent(id)}/availability`),
      write("PUT", { enabled, reason }, options),
      200,
      (value): value is Template => isOutfitSchema("OutfitTemplate", value),
      { opaqueEtag: true },
    ),
  plans: (filters: Filters = {}) =>
    requestJson(
      path("outfit-plans", filters),
      { method: "GET" },
      200,
      (value): value is components["schemas"]["OutfitPlanPage"] =>
        isOutfitSchema("OutfitPlanPage", value),
    ),
  plan: (id: string) =>
    requestJson(
      path(`outfit-plans/${encodeURIComponent(id)}`),
      { method: "GET" },
      200,
      (value): value is Plan => isOutfitSchema("OutfitPlan", value),
    ),
  createPlan: (
    templateVersion: string,
    definition: PlanDefinition,
    reason: string,
    options: WriteOptions,
  ) =>
    requestJson(
      path("outfit-plans"),
      write("POST", { templateVersion, definition, reason }, options),
      201,
      (value): value is Plan => isOutfitSchema("OutfitPlan", value),
    ),
  images: (filters: NonNullable<operations["listOutfitImages"]["parameters"]["query"]> = {}) =>
    requestJson(
      path("outfit-images", filters),
      { method: "GET" },
      200,
      (value): value is components["schemas"]["OutfitImageProfilePage"] =>
        isOutfitSchema("OutfitImageProfilePage", value),
    ),
  image: (id: string) =>
    requestJson(
      path(`outfit-images/${encodeURIComponent(id)}`),
      { method: "GET" },
      200,
      (value): value is ImageProfile => isOutfitSchema("OutfitImageProfile", value),
      { opaqueEtag: true },
    ),
  saveImage: (
    id: string,
    definition: ImageDefinition,
    confirmed: boolean,
    reuseEnabled: boolean,
    reason: string,
    options: WriteOptions,
  ) =>
    requestJson(
      path(`outfit-images/${encodeURIComponent(id)}`),
      write("PUT", { definition, confirmed, reuseEnabled, reason }, options),
      200,
      (value): value is ImageProfile => isOutfitSchema("OutfitImageProfile", value),
      { opaqueEtag: true },
    ),
  uses: (filters: Filters = {}) =>
    requestJson(
      path("outfit-uses", filters),
      { method: "GET" },
      200,
      (value): value is components["schemas"]["DailyOutfitUsePage"] =>
        isOutfitSchema("DailyOutfitUsePage", value),
    ),
};

export function describeLibraryError(error: AdminApiError): string {
  if (
    error.code === "INVALID_ARGUMENT" &&
    typeof error.details?.fieldHint === "string" &&
    error.details.fieldHint.length <= 500
  )
    return error.details.fieldHint;
  if (error.code === "OUTFIT_NOT_ELIGIBLE")
    return "这项内容暂不符合选用条件，请检查分类、方案与素材状态。";
  return describeAdminApiError(error, true);
}
