import { describe, expect, it } from "vitest";
import { isContractSchema } from "@five/api-contract/outfit-library";
import { createDemoDailyContent } from "../today/demo-published-content.reader";
import { selectUserRecommendations } from "./user-operations.service";

function content() {
  const value = createDemoDailyContent("2026-09-19")!;
  value.looks = ["commute", "daily", "unknown"].map((code, i) => ({
    ...value.looks[0]!,
    lookId: `look-${i}`,
    scenario: { code, label: code },
    coverImage: {
      ...value.looks[0]!.coverImage,
      assetId: `asset-${i}`,
      url: `/api/v1/image-assets/asset-${i}`,
    },
    sortOrder: (i + 1) as 1 | 2 | 3,
  }));
  return value;
}
describe("real catalogue recommendation semantics", () => {
  it("accepts the relative image delivery URLs returned by the real public API", () => {
    expect(
      isContractSchema(
        "UserRecommendation",
        selectUserRecommendations("2026-09-19", content(), { audience: "all", scenes: [] }),
      ),
    ).toBe(true);
  });
  it("ranks legacy daily outfits for casual preference without changing outfits or colors", () => {
    const daily = content();
    const result = selectUserRecommendations("2026-09-19", daily, {
      audience: "all",
      scenes: ["casual"],
    });
    expect(result.looks.map((l) => l.lookId)).toEqual(["look-1", "look-0", "look-2"]);
    expect(result.looks[0]).toEqual(daily.looks[1]);
    expect(
      selectUserRecommendations("2026-09-19", daily, { audience: "all", scenes: ["commute"] })
        .looks[0],
    ).toEqual(daily.looks[0]);
  });
  it.each([
    "javascript:alert(1)",
    "//evil.test/photo.png",
    "https://safe.test/\nimage",
    "/\\evil.test/image",
    "data:image/png;base64,AAA",
  ])("rejects unsafe image address %s", (url) => {
    const daily = content();
    daily.looks[0]!.coverImage.url = url;
    expect(
      isContractSchema(
        "UserRecommendation",
        selectUserRecommendations("2026-09-19", daily, { audience: "all", scenes: [] }),
      ),
    ).toBe(false);
  });
});
