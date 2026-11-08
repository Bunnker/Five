import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { imageMatchesElementFilters } from "./outfit-library.rules";
import { parseOutfitLibraryFilters } from "./outfit-library.service";
import { isOutfitSchema } from "./outfit-library.validation";

const examples = JSON.parse(
  readFileSync(resolve(process.cwd(), "../../docs/api/examples/outfit-library.json"), "utf8"),
) as Record<string, { example: { value: unknown } }>;
function profile() {
  const value = structuredClone(examples.images?.example.value);
  if (!isOutfitSchema("OutfitImageProfilePage", value) || !value.items[0]?.profile)
    throw new Error("Invalid image fixture");
  return value.items[0].profile;
}

describe("catalogue day-element filters", () => {
  it("validates independent element and cover-purpose filters", () => {
    expect(
      parseOutfitLibraryFilters("images", {
        dayElement: "metal",
        imageSlot: "required_alternative",
      }),
    ).toEqual({ limit: 20, dayElement: "metal", imageSlot: "required_alternative" });
    expect(parseOutfitLibraryFilters("images", { imageSlot: "required_primary" })).toEqual({
      limit: 20,
      imageSlot: "required_primary",
    });
    expect(parseOutfitLibraryFilters("images", { dayElement: "金" })).toBeNull();
    expect(parseOutfitLibraryFilters("images", { imageSlot: "cover" })).toBeNull();
    expect(parseOutfitLibraryFilters("templates", { dayElement: "metal" })).toBeNull();
  });

  it("matches black/white clothing to a metal-day alternate without promoting its reuse status", () => {
    const value = profile();
    value.confirmed = false;
    value.reuseEnabled = false;
    expect(imageMatchesElementFilters(value, "metal", "required_alternative")).toBe(true);
    expect(imageMatchesElementFilters(value, "wood", "required_alternative")).toBe(false);
    expect(value.confirmed).toBe(false);
    expect(value.reuseEnabled).toBe(false);
  });

  it("checks primary color positions for a cover, not only the color set", () => {
    const value = profile();
    for (const part of value.definition.parts)
      for (const color of part.colors)
        color.colorCode = color.role === "primary" ? "white" : "black";
    expect(imageMatchesElementFilters(value, "metal")).toBe(true);
    expect(imageMatchesElementFilters(value, "metal", "required_alternative")).toBe(false);
  });

  it("includes positive-color detail material in general search but excludes it from covers", () => {
    const value = profile();
    value.definition.composition = "detail";
    value.definition.parts = [value.definition.parts[0]!];
    value.definition.parts[0]!.colors = [{ role: "secondary", colorCode: "white" }];
    expect(imageMatchesElementFilters(value, "metal")).toBe(true);
    expect(imageMatchesElementFilters(value, "metal", "required_primary")).toBe(false);
    expect(imageMatchesElementFilters(value, undefined, "required_alternative")).toBe(false);
  });

  it("keeps unknown classifications visible only when no element/purpose filter is requested", () => {
    expect(imageMatchesElementFilters(null)).toBe(true);
    expect(imageMatchesElementFilters(null, "metal")).toBe(false);
    expect(imageMatchesElementFilters(null, undefined, "required_primary")).toBe(false);
  });
});
