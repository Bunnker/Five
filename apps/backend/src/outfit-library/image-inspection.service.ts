import type { LibraryWriteContext } from "./outfit-library.types";
import type { ImageInspectionStore } from "./image-inspection";
import { isLibraryResourceId } from "./outfit-library.service";
import { isOutfitSchema } from "./outfit-library.validation";
import { CONTENT_LIFECYCLE_IDEMPOTENCY_KEY_PATTERN } from "../content-lifecycle/content-lifecycle.values";

const invalid = (message: string) => ({ kind: "invalid_argument" as const, message });
export class ImageInspectionService {
  constructor(private readonly store: ImageInspectionStore) {}
  read(assetId: string, query: unknown = {}) {
    if (
      !isLibraryResourceId(assetId) ||
      query === null ||
      typeof query !== "object" ||
      Array.isArray(query)
    )
      return Promise.resolve(invalid("素材或分页参数无效。"));
    const entries = Object.entries(query);
    if (
      entries.some(
        ([key, value]) =>
          !["limit", "cursor"].includes(key) ||
          typeof value !== "string" ||
          !/^[1-9]\d*$/u.test(value),
      )
    )
      return Promise.resolve(invalid("分页参数无效。"));
    const values = Object.fromEntries(entries);
    const limit = values.limit === undefined ? 20 : Number(values.limit);
    const before = values.cursor === undefined ? undefined : Number(values.cursor);
    if (
      !Number.isSafeInteger(limit) ||
      limit < 1 ||
      limit > 50 ||
      (before !== undefined && (!Number.isSafeInteger(before) || before < 1))
    )
      return Promise.resolve(invalid("分页参数无效。"));
    return this.store.read(assetId, { limit, ...(before === undefined ? {} : { before }) });
  }
  append(assetId: string, body: unknown, context: LibraryWriteContext) {
    if (
      !isLibraryResourceId(assetId) ||
      !isOutfitSchema("OutfitImageInspectionRequest", body) ||
      !CONTENT_LIFECYCLE_IDEMPOTENCY_KEY_PATTERN.test(context.idempotencyKey)
    )
      return Promise.resolve(invalid("检查字段不完整或格式无效。"));
    return this.store.append(assetId, body, context);
  }
}
