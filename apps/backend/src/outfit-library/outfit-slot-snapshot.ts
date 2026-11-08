import type { components } from "@five/api-contract";

export function outfitSlotSnapshot(
  modules: components["schemas"]["DraftModules"],
  imageSlot: components["schemas"]["DailyImageSlot"],
  selection: { assetId: string; revision: number } | null,
  audience?: components["schemas"]["Audience"],
) {
  const channel =
    audience === undefined
      ? undefined
      : modules.audience_channels?.find((item) => item.audience.code === audience.code);
  const visual = audience === undefined ? modules.visual_and_rights : channel?.visual_and_rights;
  const copy = audience === undefined ? modules.copy_and_formula : channel?.copy_and_formula;
  const look = visual?.looks.find((item) => item.imageSlot === imageSlot) ?? null;
  const formula = copy?.outfitFormulas.find((item) => item.formulaId === look?.formulaId);
  // References belonging to a different look can change independently.
  const definition = formula === undefined ? null : { ...formula, lookIds: [] };
  return {
    ...(audience === undefined ? {} : { audienceCode: audience.code }),
    look,
    formula: definition,
    selection,
  };
}
