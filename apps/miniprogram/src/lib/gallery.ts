import type { ContentView, LookView } from "./content";

export type GallerySelection = {
  activeLookId: string;
  activeLook: LookView | null;
  activeFormula: ContentView["formulas"][number] | null;
  detailFormula: ContentView["formulas"][number] | null;
};

export function gallerySelection(view: ContentView | null, preferredLookId = ""): GallerySelection {
  const activeLook =
    view?.looks.find((look) => look.lookId === preferredLookId) ?? view?.looks[0] ?? null;
  return {
    activeLookId: activeLook?.lookId ?? "",
    activeLook,
    activeFormula:
      view?.formulas.find((formula) => formula.formulaId === activeLook?.formulaId) ?? null,
    detailFormula:
      view?.formulas.find((formula) => formula.formulaId === view.selectedLook?.formulaId) ?? null,
  };
}

export function lookIdForTier(view: ContentView, tierCode: unknown): string | null {
  if (!view.tiers.some((tier) => tier.tierCode === tierCode && tier.actionable)) return null;
  const formulaIds = new Set(
    view.formulas
      .filter((formula) => formula.slots.some((slot) => slot.tierCode === tierCode))
      .map((formula) => formula.formulaId),
  );
  return view.looks.find((look) => formulaIds.has(look.formulaId))?.lookId ?? null;
}
