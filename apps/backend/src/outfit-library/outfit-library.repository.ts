import type { components } from "@five/api-contract";

import type {
  DailyOutfitUse,
  DayOutfitSelectionRead,
  LibraryListFilters,
  LibraryPage,
  LibraryResult,
  LibraryWriteContext,
  OutfitImageProfile,
  OutfitPlan,
  OutfitTemplate,
  OutfitTemplateVersion,
} from "./outfit-library.types";

export interface OutfitLibraryRepository {
  selectDayOutfit(
    correctionId: string,
    imageSlot: components["schemas"]["DailyImageSlot"],
    body: components["schemas"]["SelectDayOutfitRequest"],
    revision: DayOutfitSelectionRead["revision"],
    context: LibraryWriteContext,
  ): Promise<LibraryResult<components["schemas"]["DayOutfitSelectionResult"]>>;
  getSelection(
    correctionId: string,
    imageSlot: components["schemas"]["DailyImageSlot"],
    filters: LibraryListFilters,
  ): Promise<LibraryResult<DayOutfitSelectionRead>>;
  listTemplates(filters: LibraryListFilters): Promise<LibraryResult<LibraryPage<OutfitTemplate>>>;
  getTemplate(id: string): Promise<LibraryResult<OutfitTemplate>>;
  getTemplateVersion(id: string): Promise<OutfitTemplateVersion | null>;
  createTemplate(
    body: components["schemas"]["CreateOutfitTemplateRequest"],
    context: LibraryWriteContext,
  ): Promise<LibraryResult<OutfitTemplate>>;
  updateTemplate(
    id: string,
    operation: "save_template" | "freeze_template" | "set_template_availability",
    body:
      | components["schemas"]["SaveOutfitTemplateRequest"]
      | components["schemas"]["FreezeOutfitTemplateRequest"],
    context: LibraryWriteContext,
  ): Promise<LibraryResult<OutfitTemplate>>;
  listPlans(filters: LibraryListFilters): Promise<LibraryResult<LibraryPage<OutfitPlan>>>;
  getPlan(id: string): Promise<LibraryResult<OutfitPlan>>;
  createPlan(
    body: components["schemas"]["CreateOutfitPlanRequest"],
    context: LibraryWriteContext,
  ): Promise<LibraryResult<OutfitPlan>>;
  listImages(filters: LibraryListFilters): Promise<LibraryResult<LibraryPage<OutfitImageProfile>>>;
  getImage(id: string): Promise<LibraryResult<OutfitImageProfile>>;
  saveImage(
    id: string,
    body: components["schemas"]["SaveOutfitImageProfileRequest"],
    context: LibraryWriteContext,
  ): Promise<LibraryResult<OutfitImageProfile>>;
  listUses(filters: LibraryListFilters): Promise<LibraryResult<LibraryPage<DailyOutfitUse>>>;
}
