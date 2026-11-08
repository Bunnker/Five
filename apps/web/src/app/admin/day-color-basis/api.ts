import type { components } from "@five/api-contract";
import { isOutfitSchema } from "@five/api-contract/outfit-library";
import { adminApi, requestJson, type AdminApiResult } from "../admin-api";
import type { CorrectionSession } from "../admin-day-image-adapter";

export type ColorBasisChangeResult = components["schemas"]["DayColorBasisChangeResult"];
export type ColorBasisCommand = components["schemas"]["SetDayColorBasisRequest"];

export const dayColorBasisApi = {
  async read(correctionId: string): Promise<AdminApiResult<CorrectionSession>> {
    const result = await adminApi.getDayCorrection(correctionId);
    if (!result.ok) return result;
    const etag = result.response.headers.get("ETag");
    if (etag === null || result.data.correctionId !== correctionId)
      return {
        ok: false,
        error: { kind: "api-error", status: 502, requestId: null, retryAfterSeconds: null },
      };
    return { ...result, data: { etag, workingCopy: result.data } };
  },
  save(session: CorrectionSession, command: ColorBasisCommand, csrfToken: string, key: string) {
    const target = session.workingCopy;
    return requestJson(
      `/admin/api/v1/day-corrections/${encodeURIComponent(target.correctionId)}/color-basis`,
      {
        method: "PUT",
        headers: {
          "Content-Type": "application/json",
          "X-CSRF-Token": csrfToken,
          "Idempotency-Key": key,
          "If-Match": session.etag,
        },
        body: JSON.stringify(command),
      },
      200,
      (value): value is ColorBasisChangeResult =>
        isOutfitSchema("DayColorBasisChangeResult", value) &&
        value.correctionId === target.correctionId &&
        value.draftId === target.draftId &&
        value.fortuneDate === target.fortuneDate &&
        value.decision.fortuneDate === target.fortuneDate &&
        value.draftRevision === target.draftRevision + 1 &&
        value.correctionRevision === target.correctionRevision + 1,
      { opaqueEtag: true },
    );
  },
};
