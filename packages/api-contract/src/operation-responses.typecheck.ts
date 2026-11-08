import type { components, operations } from "./generated";

type Assert<T extends true> = T;
type IsEqual<Left, Right> =
  (<Value>() => Value extends Left ? 1 : 2) extends <Value>() => Value extends Right ? 1 : 2
    ? true
    : false;

type ImageSetInvalidResponse = components["responses"]["ImageSetInvalid"];
type InvalidArgumentResponse = components["responses"]["InvalidArgument"];
type ResourceNotFoundResponse = components["responses"]["ResourceNotFound"];

// These compile-time checks keep the two controller-visible 422 outcomes in the
// generated public contract instead of relying on undocumented implementation behavior.
export type UpdateDraftModuleDocumentsImageSetInvalid = Assert<
  IsEqual<operations["updateDailyContentDraftModule"]["responses"][422], ImageSetInvalidResponse>
>;

export type SubmitDraftDocumentsImageSetInvalid = Assert<
  IsEqual<operations["submitDailyContentDraft"]["responses"][422], ImageSetInvalidResponse>
>;

// Visual correction endpoints expose the same 422 shape the controllers emit
// when a candidate or image set no longer belongs to the working copy.
export type PatchDayCorrectionDocumentsImageSetInvalid = Assert<
  IsEqual<operations["patchDayCorrectionWorkingCopy"]["responses"][422], ImageSetInvalidResponse>
>;
export type SelectDayCorrectionImageDocumentsImageSetInvalid = Assert<
  IsEqual<
    operations["selectDayCorrectionImageCandidate"]["responses"][422],
    ImageSetInvalidResponse
  >
>;
export type ReuseDayCorrectionImageDocumentsImageSetInvalid = Assert<
  IsEqual<operations["reuseDayCorrectionImage"]["responses"][422], ImageSetInvalidResponse>
>;
export type UploadDayCorrectionImageDocumentsImageSetInvalid = Assert<
  IsEqual<operations["uploadDayCorrectionImage"]["responses"][422], ImageSetInvalidResponse>
>;

// Every lifecycle write can reject malformed input before reaching the domain
// service and can report that its target version or fortune date does not exist.
export type ScheduleDocumentsInvalidArgument = Assert<
  IsEqual<operations["scheduleDailyContentVersion"]["responses"][400], InvalidArgumentResponse>
>;
export type ScheduleDocumentsResourceNotFound = Assert<
  IsEqual<operations["scheduleDailyContentVersion"]["responses"][404], ResourceNotFoundResponse>
>;
export type CancelScheduleDocumentsInvalidArgument = Assert<
  IsEqual<operations["cancelDailyContentSchedule"]["responses"][400], InvalidArgumentResponse>
>;
export type CancelScheduleDocumentsResourceNotFound = Assert<
  IsEqual<operations["cancelDailyContentSchedule"]["responses"][404], ResourceNotFoundResponse>
>;
export type PublishDocumentsInvalidArgument = Assert<
  IsEqual<operations["publishDailyContentVersion"]["responses"][400], InvalidArgumentResponse>
>;
export type PublishDocumentsResourceNotFound = Assert<
  IsEqual<operations["publishDailyContentVersion"]["responses"][404], ResourceNotFoundResponse>
>;
export type WithdrawDocumentsInvalidArgument = Assert<
  IsEqual<operations["withdrawDailyContentVersion"]["responses"][400], InvalidArgumentResponse>
>;
export type WithdrawDocumentsResourceNotFound = Assert<
  IsEqual<operations["withdrawDailyContentVersion"]["responses"][404], ResourceNotFoundResponse>
>;
export type RollbackDocumentsInvalidArgument = Assert<
  IsEqual<operations["rollbackDailyContentDay"]["responses"][400], InvalidArgumentResponse>
>;
export type RollbackDocumentsResourceNotFound = Assert<
  IsEqual<operations["rollbackDailyContentDay"]["responses"][404], ResourceNotFoundResponse>
>;

export type OutfitSelectionDocumentsConflict = Assert<
  IsEqual<
    operations["selectDayOutfit"]["responses"][412],
    components["responses"]["RevisionMismatch"]
  >
>;
export type OutfitSelectionDocumentsIneligible = Assert<
  IsEqual<
    operations["selectDayOutfit"]["responses"][422],
    components["responses"]["OutfitNotEligible"]
  >
>;
export type OutfitSelectionPendingUsesSameResult = Assert<
  IsEqual<
    operations["selectDayOutfit"]["responses"][202]["content"]["application/json"],
    operations["selectDayOutfit"]["responses"][200]["content"]["application/json"]
  >
>;
export type OutfitSelectionRequiresExistingGuards = Assert<
  IsEqual<
    Extract<
      keyof NonNullable<operations["selectDayOutfit"]["parameters"]["header"]>,
      "If-Match" | "Idempotency-Key" | "X-CSRF-Token"
    >,
    "If-Match" | "Idempotency-Key" | "X-CSRF-Token"
  >
>;
export type PublicLookKeepsLibraryMetadataPrivate = Assert<
  IsEqual<
    Extract<
      keyof components["schemas"]["PublicLook"],
      "planVersion" | "templateVersion" | "profileRevision" | "reservedDates"
    >,
    never
  >
>;
