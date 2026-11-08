import { createHash } from "node:crypto";
import type { components } from "@five/api-contract";

/** Withdrawal can change delivered covers without changing the content version. */
export function posterContentIdentity(content: components["schemas"]["DailyContent"]): string {
  return createHash("sha256")
    .update(
      JSON.stringify(
        content.looks.map((look) => ({
          lookId: look.lookId,
          audience: look.audience.code,
          cover: look.coverImage.assetId,
          details: look.detailImages.map((asset) => asset.assetId),
        })),
      ),
    )
    .digest("hex");
}
