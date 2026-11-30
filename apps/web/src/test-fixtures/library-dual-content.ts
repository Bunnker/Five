import { dailyContentFixture } from "./daily-content";

/** Three real selected outfits can share the same two-color formula kind. */
export function libraryDualContentFixture(audience: "women" | "men") {
  const content = dailyContentFixture();
  const domainAudience = {
    code: `adult_${audience}` as const,
    label: audience === "women" ? "成年女性" : "成年男性",
  };
  const formula = content.outfitFormulas.find((item) => item.kind === "dual")!;
  const look = content.looks.find((item) => item.formulaId === formula.formulaId)!;
  content.audience = audience;
  content.looks = [1, 2, 3].map((sortOrder) => ({
    ...structuredClone(look),
    audience: domainAudience,
    lookId: `selected-look-${audience}-${sortOrder}`,
    formulaId: `selected-formula-${audience}-${sortOrder}`,
    sortOrder,
    requiredForPublish: sortOrder !== 3,
    coverImage: {
      ...structuredClone(look.coverImage),
      assetId: `selected-asset-${audience}-${sortOrder}`,
      url: `https://cdn.five.test/selected-${audience}-${sortOrder}.png`,
    },
  }));
  content.outfitFormulas = [...content.looks].reverse().map((selected) => ({
    ...structuredClone(formula),
    audience: domainAudience,
    formulaId: selected.formulaId,
    lookIds: [selected.lookId],
  }));
  return content;
}
