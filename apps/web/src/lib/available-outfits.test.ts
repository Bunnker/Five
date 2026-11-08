import { describe, it, expect } from "vitest";
import { dailyContentFixture } from "../test-fixtures/daily-content";
import { parsePublicDailyContent } from "./today";
function twoAvailable() {
  const content = dailyContentFixture();
  const third = structuredClone(content.looks[0]!);
  third.lookId = "look-third";
  third.formulaId = "formula-third";
  third.requiredForPublish = false;
  third.sortOrder = 3;
  third.title = "另一套日常穿搭";
  third.coverImage = {
    ...third.coverImage,
    assetId: "asset-third",
    url: "https://cdn.five.test/asset-third.webp",
  };
  content.looks = [content.looks[0]!, third];
  content.outfitFormulas.push({
    ...structuredClone(content.outfitFormulas[0]!),
    formulaId: "formula-third",
    lookIds: ["look-third"],
  });
  return content;
}
describe("available outfits without a mixed alternative", () => {
  it("shows complete colors and the two real primary/supplemental looks", () => {
    const content = twoAvailable();
    const view = parsePublicDailyContent(content, content.versions.contentVersion);
    expect(view?.imagePreviewSection?.cards.map((c) => [c.lookId, c.placement])).toEqual([
      ["look-primary", "primary"],
      ["look-third", "supplemental"],
    ]);
    expect(view?.attentionSection?.groups).toHaveLength(2);
    expect(view?.basis).toBeTruthy();
  });
  it("continues showing a safe primary after an optional image is omitted", () => {
    const content = twoAvailable();
    content.looks = content.looks.slice(0, 1);
    const view = parsePublicDailyContent(content, content.versions.contentVersion);
    expect(view?.imagePreviewSection?.cards).toHaveLength(1);
  });
  it("never promotes a supplemental image into a missing primary slot", () => {
    const content = twoAvailable();
    content.looks = content.looks.slice(1);
    expect(
      parsePublicDailyContent(content, content.versions.contentVersion)?.imagePreviewSection,
    ).toBeNull();
  });
});
