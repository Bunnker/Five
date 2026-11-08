import type { PoolClient } from "pg";
import { describe, expect, it, vi } from "vitest";

import type { DailyOutfitUse } from "./outfit-library.types";
import { bindFrozenOutfitUses } from "./postgres-outfit-lifecycle";

const women = { code: "adult_women", label: "成年女性" };
const men = { code: "adult_men", label: "成年男性" };
const now = "2026-08-03T04:00:00.000Z";
const slots = ["required_primary", "required_alternative", "optional"] as const;

function reservation(input: {
  audience?: DailyOutfitUse["audience"];
  imageSlot: DailyOutfitUse["imageSlot"];
  assetId: string;
}): DailyOutfitUse {
  return {
    ...input,
    useId: `use-${input.audience?.code ?? "legacy"}-${input.imageSlot}`,
    revision: 1,
    fortuneDate: "2026-08-03",
    draftId: "draft-frozen-channel-conflict",
    planVersion: "plan-conflict-fixture",
    profileRevision: null,
    contentVersion: null,
    origin: "generated",
    status: "reserved",
    reason: "准备发布的既有预留",
    createdAt: now,
    updatedAt: now,
    usedAt: null,
  };
}

function frozenCover(audienceCode: string, imageSlot: string): string {
  return `asset-${audienceCode}-${imageSlot}`;
}

function clientFor(existing: readonly DailyOutfitUse[]) {
  const write = vi.fn();
  const query = vi.fn(async (sql: string) => {
    if (/^\s*(INSERT|UPDATE|DELETE|TRUNCATE)\b/iu.test(sql)) {
      write(sql);
      throw new Error("A conflicting freeze must not begin writing");
    }
    if (sql.includes("to_regclass")) return { rows: [{ table_name: "daily_outfit_uses" }] };
    if (sql.includes("FROM daily_outfit_uses usage"))
      return { rows: existing.map((value) => ({ value })) };
    if (sql.includes("FROM daily_image_sets")) {
      return {
        rows: [
          {
            fortune_date: "2026-08-03",
            slots: [women, men].flatMap((audience) =>
              slots.map((imageSlot) => ({
                audience,
                imageSlot,
                coverAssetId: frozenCover(audience.code, imageSlot),
              })),
            ),
          },
        ],
      };
    }
    throw new Error(`Unexpected query in freeze conflict fixture: ${sql}`);
  });
  return { client: { query } as unknown as PoolClient, write };
}

describe("frozen outfit reservation identity", () => {
  it("rejects an open legacy reservation instead of inferring a channel before any writes", async () => {
    const { client, write } = clientFor([
      reservation({
        audience: women,
        imageSlot: "required_primary",
        assetId: frozenCover(women.code, "required_primary"),
      }),
      reservation({
        imageSlot: "required_alternative",
        assetId: frozenCover(women.code, "required_alternative"),
      }),
    ]);

    await expect(
      bindFrozenOutfitUses(
        client,
        "draft-frozen-channel-conflict",
        "content-channel-conflict",
        now,
      ),
    ).rejects.toThrow("Reserved outfit does not match its frozen channel slot");
    expect(write).not.toHaveBeenCalled();
  });

  it("rejects a different cover in the same channel and slot before binding an earlier valid use", async () => {
    const { client, write } = clientFor([
      reservation({
        audience: women,
        imageSlot: "required_primary",
        assetId: frozenCover(women.code, "required_primary"),
      }),
      reservation({
        audience: men,
        imageSlot: "required_primary",
        assetId: "asset-men-previous-selection",
      }),
    ]);

    await expect(
      bindFrozenOutfitUses(
        client,
        "draft-frozen-channel-conflict",
        "content-channel-conflict",
        now,
      ),
    ).rejects.toThrow("Reserved outfit does not match its frozen channel slot");
    expect(write).not.toHaveBeenCalled();
  });
});
