import type { components } from "@five/api-contract";

import {
  inspectImageClassification,
  inspectOutfitPlan,
  inspectOutfitTemplate,
} from "./outfit-library.rules";
import type { OutfitLibraryRepository } from "./outfit-library.repository";
import type {
  DayOutfitSelectionRead,
  LibraryListFilters,
  LibraryResult,
  LibraryWriteContext,
  OutfitImageProfile,
  OutfitPlan,
  OutfitTemplate,
} from "./outfit-library.types";
import { isOutfitSchema } from "./outfit-library.validation";
import { inspectOutfitProjection } from "./outfit-plan-projection";

// The implementation is replaceable at the complete library interface. HTTP and
// seed import cross the same validation and version rules before persistence.
export type OutfitLibraryList = "templates" | "plans" | "images" | "uses" | "selection";

const allowedFilters: Record<OutfitLibraryList, ReadonlySet<string>> = {
  selection: new Set(["limit", "cursor", "audience"]),
  templates: new Set(["limit", "cursor", "month", "scenario", "theme", "enabled"]),
  plans: new Set(["limit", "cursor", "month", "scenario", "theme", "templateVersion"]),
  images: new Set([
    "limit",
    "cursor",
    "planVersion",
    "colorCode",
    "dayElement",
    "imageSlot",
    "category",
    "eligible",
    "month",
    "scenario",
  ]),
  uses: new Set(["limit", "cursor", "fortuneDate", "assetId", "planVersion", "status"]),
};

function invalid<T>(message = "字段不完整或格式无效，请检查后重试。"): LibraryResult<T> {
  return { kind: "invalid_argument", message };
}

export function isLibraryResourceId(value: unknown): value is string {
  return (
    typeof value === "string" &&
    value.length >= 1 &&
    value.length <= 128 &&
    !Array.from(value).some(
      (character) => character.charCodeAt(0) <= 32 || character.charCodeAt(0) === 127,
    )
  );
}

export function parseOutfitLibraryFilters(
  kind: OutfitLibraryList,
  query: unknown,
): LibraryListFilters | null {
  if (query === null || typeof query !== "object" || Array.isArray(query)) return null;
  const values = Object.entries(query);
  if (values.some(([key, value]) => !allowedFilters[kind].has(key) || typeof value !== "string"))
    return null;
  const result: LibraryListFilters = { limit: 20 };
  for (const [key, value] of values) {
    if (typeof value !== "string") return null;
    if (key === "limit" || key === "month") {
      if (!/^[1-9]\d?$/u.test(value)) return null;
      const number = Number(value);
      if (number > (key === "month" ? 12 : 50)) return null;
      result[key] = number;
    } else if (key === "enabled" || key === "eligible") {
      if (value !== "true" && value !== "false") return null;
      result[key] = value === "true";
    } else if (key === "cursor") {
      if (value.length < 1 || value.length > 256) return null;
      result.cursor = value;
    } else if (key === "audience") {
      if (!isOutfitSchema("ProductionChannelAudienceCode", value)) return null;
      result.audience = value;
    } else if (key === "category") {
      if (!isOutfitSchema("OutfitGarmentCategory", value)) return null;
      result.category = value;
    } else if (key === "dayElement") {
      if (!isOutfitSchema("ElementCode", value)) return null;
      result.dayElement = value;
    } else if (key === "imageSlot") {
      if (!isOutfitSchema("DailyImageSlot", value)) return null;
      result.imageSlot = value;
    } else if (key === "status") {
      if (!isOutfitSchema("DailyOutfitUseStatus", value)) return null;
      result.status = value;
    } else if (key === "fortuneDate") {
      if (!isOutfitSchema("FortuneDate", value)) return null;
      result.fortuneDate = value;
    } else if (key === "scenario" || key === "theme" || key === "colorCode") {
      if (!isOutfitSchema("OutfitLibraryCode", value)) return null;
      result[key] = value;
    } else if (key === "templateVersion" || key === "planVersion" || key === "assetId") {
      if (!isLibraryResourceId(value)) return null;
      result[key] = value;
    }
  }
  return result;
}

export class OutfitLibraryService {
  constructor(private readonly repository: OutfitLibraryRepository) {}

  async list(kind: Exclude<OutfitLibraryList, "selection">, query: unknown) {
    const filters = parseOutfitLibraryFilters(kind, query);
    if (filters === null) return invalid("筛选条件或分页参数无效。");
    try {
      switch (kind) {
        case "templates":
          return await this.repository.listTemplates(filters);
        case "plans":
          return await this.repository.listPlans(filters);
        case "images":
          return await this.repository.listImages(filters);
        case "uses":
          return await this.repository.listUses(filters);
      }
    } catch (error) {
      if (error instanceof Error && error.message === "invalid_cursor")
        return invalid("分页位置已失效，请从第一页重新查看。");
      throw error;
    }
  }

  async getSelection(correctionId: string, imageSlot: string, query: unknown) {
    const filters = parseOutfitLibraryFilters("selection", query);
    if (
      !isLibraryResourceId(correctionId) ||
      !isOutfitSchema("DailyImageSlot", imageSlot) ||
      filters === null
    )
      return invalid<DayOutfitSelectionRead>("日期、图片用途或分页参数无效。");
    try {
      return await this.repository.getSelection(correctionId, imageSlot, filters);
    } catch (error) {
      if (error instanceof Error && error.message === "invalid_cursor")
        return invalid<DayOutfitSelectionRead>("候选内容已更新，请从第一页重新查看。");
      throw error;
    }
  }

  selectDayOutfit(
    correctionId: string,
    imageSlot: string,
    body: unknown,
    revision: DayOutfitSelectionRead["revision"],
    context: LibraryWriteContext,
  ) {
    if (
      !isLibraryResourceId(correctionId) ||
      !isOutfitSchema("DailyImageSlot", imageSlot) ||
      !isOutfitSchema("SelectDayOutfitRequest", body)
    )
      return Promise.resolve(invalid<components["schemas"]["DayOutfitSelectionResult"]>());
    return this.repository.selectDayOutfit(correctionId, imageSlot, body, revision, context);
  }

  getTemplate(id: string) {
    return isLibraryResourceId(id)
      ? this.repository.getTemplate(id)
      : Promise.resolve(invalid<OutfitTemplate>());
  }

  getPlan(id: string) {
    return isLibraryResourceId(id)
      ? this.repository.getPlan(id)
      : Promise.resolve(invalid<OutfitPlan>());
  }

  getImage(id: string) {
    return isLibraryResourceId(id)
      ? this.repository.getImage(id)
      : Promise.resolve(invalid<OutfitImageProfile>());
  }

  async createTemplate(
    body: unknown,
    context: LibraryWriteContext,
  ): Promise<LibraryResult<OutfitTemplate>> {
    if (!isOutfitSchema("CreateOutfitTemplateRequest", body)) return invalid();
    const problem = inspectOutfitTemplate(body.definition);
    return problem === null ? this.repository.createTemplate(body, context) : invalid(problem);
  }

  async saveTemplate(
    id: string,
    body: unknown,
    context: LibraryWriteContext,
  ): Promise<LibraryResult<OutfitTemplate>> {
    if (!isLibraryResourceId(id) || !isOutfitSchema("SaveOutfitTemplateRequest", body))
      return invalid();
    const problem = inspectOutfitTemplate(body.definition);
    return problem === null
      ? this.repository.updateTemplate(id, "save_template", body, context)
      : invalid(problem);
  }

  async freezeTemplate(
    id: string,
    body: unknown,
    context: LibraryWriteContext,
  ): Promise<LibraryResult<OutfitTemplate>> {
    if (!isLibraryResourceId(id) || !isOutfitSchema("FreezeOutfitTemplateRequest", body))
      return invalid();
    return this.repository.updateTemplate(id, "freeze_template", body, context);
  }

  async setTemplateAvailability(
    id: string,
    body: unknown,
    context: LibraryWriteContext,
  ): Promise<LibraryResult<OutfitTemplate>> {
    if (!isLibraryResourceId(id) || !isOutfitSchema("SetOutfitTemplateAvailabilityRequest", body))
      return invalid();
    return this.repository.updateTemplate(id, "set_template_availability", body, context);
  }

  async createPlan(
    body: unknown,
    context: LibraryWriteContext,
  ): Promise<LibraryResult<OutfitPlan>> {
    if (!isOutfitSchema("CreateOutfitPlanRequest", body)) return invalid();
    const template = await this.repository.getTemplateVersion(body.templateVersion);
    if (template === null) return { kind: "not_found" };
    const problem =
      inspectOutfitPlan(body.definition, template.definition) ??
      inspectOutfitProjection(body.definition);
    return problem === null ? this.repository.createPlan(body, context) : invalid(problem);
  }

  async saveImage(
    id: string,
    body: unknown,
    context: LibraryWriteContext,
  ): Promise<LibraryResult<OutfitImageProfile>> {
    if (!isLibraryResourceId(id) || !isOutfitSchema("SaveOutfitImageProfileRequest", body))
      return invalid();
    const plans: components["schemas"]["OutfitPlanDefinition"][] = [];
    for (const planVersion of body.definition.planVersions) {
      const plan = await this.repository.getPlan(planVersion);
      if (plan.kind !== "ok") return plan;
      plans.push(plan.value.definition);
    }
    const problem = inspectImageClassification(body.definition, plans);
    return problem === null ? this.repository.saveImage(id, body, context) : invalid(problem);
  }
}
