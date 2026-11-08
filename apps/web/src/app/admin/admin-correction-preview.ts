import { parseDailyExperienceViewData, type CompleteTodayPageData } from "../../lib/today";
import type { DayCorrectionWorkingCopy } from "./admin-api";

/** The API adapter validates snapshot ownership. Presentation uses the same
 * complete parser as public views; it never invents missing images or copy.
 * Undefined is reserved for an older server without this response field. */
export function correctionPreview(
  workingCopy: DayCorrectionWorkingCopy,
): CompleteTodayPageData | null | undefined {
  const preview = workingCopy.preview;
  if (preview === undefined) return undefined;
  if (preview.content === null) return null;
  return parseDailyExperienceViewData(
    preview.content,
    preview.requestContext,
    preview.publicContentContext,
    preview.content.versions.contentVersion,
  );
}
