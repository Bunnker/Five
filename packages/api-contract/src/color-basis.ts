import type { components } from "./generated";

type PublicColorBasis = components["schemas"]["PublicColorBasis"];
export const COLOR_BASIS_LABELS: Readonly<
  Record<components["schemas"]["ElementCode"], PublicColorBasis["elementLabel"]>
> = {
  wood: "木",
  fire: "火",
  earth: "土",
  metal: "金",
  water: "水",
};

// Shared by browsers and the native mini-program; no DOM or URL dependency.
export function isPublicColorBasis(value: unknown): value is PublicColorBasis {
  if (value === null || typeof value !== "object" || Array.isArray(value)) return false;
  const basis = value as Record<string, unknown>;
  const keys = Object.keys(basis);
  return (
    keys.length === 3 &&
    keys.every((key) => ["mode", "element", "elementLabel"].includes(key)) &&
    (basis.mode === "automatic" || basis.mode === "manual") &&
    typeof basis.element === "string" &&
    Object.prototype.hasOwnProperty.call(COLOR_BASIS_LABELS, basis.element) &&
    basis.elementLabel === COLOR_BASIS_LABELS[basis.element as keyof typeof COLOR_BASIS_LABELS]
  );
}
