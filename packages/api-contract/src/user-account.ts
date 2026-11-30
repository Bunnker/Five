import type { components } from "./generated";
type S = components["schemas"];
export const OUTFIT_PREFERENCE_CONFIRMATION_VERSION = 1;
export type UserResponseName =
  "UserProfileResponse" | "UserRecommendation" | "UserFeedback" | "UserFeedbackList";
const record = (v: unknown): v is Record<string, unknown> =>
  !!v && typeof v === "object" && !Array.isArray(v);
const str = (v: unknown, max: number, min = 0): v is string =>
  typeof v === "string" && [...v].length >= min && [...v].length <= max;
const int = (v: unknown, min = 0): v is number =>
  typeof v === "number" && Number.isSafeInteger(v) && v >= min;
const date = (v: unknown) => str(v, 40, 10) && Number.isFinite(Date.parse(v));
const audience = (v: unknown) => v === "all" || v === "women" || v === "men";
function preferences(v: unknown) {
  return (
    record(v) &&
    audience(v.audience) &&
    (v.audienceConfirmationVersion === undefined ||
      (v.audience !== "all" && int(v.audienceConfirmationVersion, 1))) &&
    Array.isArray(v.scenes) &&
    v.scenes.length <= 2 &&
    new Set(v.scenes).size === v.scenes.length &&
    v.scenes.every((s) => s === "commute" || s === "casual")
  );
}
function profile(v: unknown) {
  return (
    record(v) &&
    str(v.id, 36, 36) &&
    str(v.nickname, 32) &&
    (v.avatarDataUrl === null ||
      (str(v.avatarDataUrl, 120100) &&
        /^data:image\/jpeg;base64,[A-Za-z0-9+/=]+$/.test(v.avatarDataUrl))) &&
    preferences(v.preferences) &&
    ["active", "suspended", "closed"].includes(String(v.status)) &&
    int(v.revision, 1) &&
    date(v.createdAt) &&
    date(v.lastLoginAt) &&
    (v.deletionRequestedAt === null || date(v.deletionRequestedAt))
  );
}
function feedback(v: unknown) {
  return (
    record(v) &&
    str(v.id, 128, 1) &&
    (v.userId === null || str(v.userId, 36, 36)) &&
    ["content_error", "product_feedback"].includes(String(v.category)) &&
    str(v.message, 2000, 1) &&
    str(v.fortuneDate, 10, 10) &&
    str(v.contentVersion, 128, 1) &&
    (v.lookId === null || str(v.lookId, 128, 1)) &&
    ["received", "in_progress", "resolved"].includes(String(v.status)) &&
    str(v.handlingNote, 2000) &&
    int(v.revision, 1) &&
    date(v.createdAt) &&
    date(v.updatedAt)
  );
}
/** Narrow mobile response validator; image bodies are matched back to the independently parsed public snapshot. */
export function isUserResponse<N extends UserResponseName>(name: N, value: unknown): value is S[N] {
  if (!record(value)) return false;
  switch (name) {
    case "UserProfileResponse":
      return (
        profile(value.profile) &&
        Array.isArray(value.audienceOptions) &&
        value.audienceOptions.length === 3 &&
        new Set(value.audienceOptions.map((o) => (record(o) ? o.audience : null))).size === 3 &&
        value.audienceOptions.every(
          (o) =>
            record(o) &&
            audience(o.audience) &&
            typeof o.enabled === "boolean" &&
            str(o.message, 200),
        )
      );
    case "UserFeedback":
      return feedback(value);
    case "UserFeedbackList":
      return (
        Array.isArray(value.items) &&
        value.items.length <= 20 &&
        value.items.every(feedback) &&
        int(value.total) &&
        (value.nextOffset === null || int(value.nextOffset))
      );
    case "UserRecommendation":
      return (
        str(value.fortuneDate, 10, 10) &&
        (value.contentVersion === null || str(value.contentVersion, 128, 1)) &&
        preferences(value.preferences) &&
        int(value.availableCount) &&
        value.targetCount === 3 &&
        ["ready", "insufficient", "unavailable"].includes(String(value.status)) &&
        str(value.message, 500) &&
        Array.isArray(value.looks) &&
        value.looks.length <= 3 &&
        new Set(value.looks.map((l) => (record(l) ? l.lookId : null))).size ===
          value.looks.length &&
        value.looks.every(
          (l) =>
            record(l) &&
            str(l.lookId, 128, 1) &&
            record(l.coverImage) &&
            str(l.coverImage.assetId, 128, 1),
        ) &&
        Array.isArray(value.excluded) &&
        value.excluded.length <= 3 &&
        value.excluded.every((l) => record(l) && str(l.lookId, 128, 1) && str(l.reason, 100, 1))
      );
  }
}
