import type { components } from "@five/api-contract";

export type OutfitTemplate = components["schemas"]["OutfitTemplate"];
export type OutfitTemplateVersion = components["schemas"]["OutfitTemplateVersion"];
export type OutfitTemplateDefinition = components["schemas"]["OutfitTemplateDefinition"];
export type OutfitPlan = components["schemas"]["OutfitPlan"];
export type OutfitPlanDefinition = components["schemas"]["OutfitPlanDefinition"];
export type OutfitPlanPart = components["schemas"]["OutfitPlanPart"];
export type OutfitImageProfile = components["schemas"]["OutfitImageProfile"];
export type OutfitImageProfileVersion = components["schemas"]["OutfitImageProfileVersion"];
export type OutfitImageProfileDefinition = components["schemas"]["OutfitImageProfileDefinition"];
export type DailyOutfitUse = components["schemas"]["DailyOutfitUse"];
export type PublishedOutfitImage = {
  assetId: string;
  sha256: string | null;
  imageGroupId: string | null;
};
export type DayOutfitSelectionRead = {
  selection: components["schemas"]["DayOutfitSelection"];
  revision: { correctionRevision: number; draftRevision: number };
};
export type OutfitEligibilityReason = components["schemas"]["OutfitEligibilityReason"];
export type LibraryPage<T> = { items: T[]; nextCursor: string | null };

export type LibraryFailure =
  | { kind: "invalid_argument"; message: string }
  | { kind: "not_found" }
  | { kind: "invalid_state"; message: string }
  | {
      kind: "working_revision_mismatch";
      revision: { correctionRevision: number; draftRevision: number };
    }
  | { kind: "revision_mismatch"; etag: string }
  | { kind: "idempotency_conflict" }
  | { kind: "ineligible"; reasons: OutfitEligibilityReason[]; message: string };
export type LibraryResult<T> =
  | { kind: "ok"; value: T; etag: string | null; created: boolean; accepted?: boolean }
  | LibraryFailure;

export type LibraryWriteContext = {
  actorId: string;
  requestId: string;
  occurredAt: string;
  idempotencyKey: string;
  ifMatch?: string;
};

export type LibraryListFilters = {
  limit: number;
  audience?: components["schemas"]["ProductionChannelAudienceCode"];
  cursor?: string;
  month?: number;
  scenario?: string;
  theme?: string;
  enabled?: boolean;
  eligible?: boolean;
  templateVersion?: string;
  planVersion?: string;
  assetId?: string;
  colorCode?: string;
  dayElement?: components["schemas"]["ElementCode"];
  imageSlot?: components["schemas"]["DailyImageSlot"];
  category?: components["schemas"]["OutfitGarmentCategory"];
  fortuneDate?: string;
  status?: DailyOutfitUse["status"];
};
