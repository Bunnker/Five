import { describe, expect, it } from "vitest";
import { DeterministicDraftGenerator } from "../content-production/deterministic-draft.generator";
import { resolveOutfitSelectionChannel } from "./outfit-selection-channel";

const date = "2026-09-08";
const women = { code: "adult_women", label: "成年女性" };
const men = { code: "adult_men", label: "成年男性" };

describe("explicit outfit selection channel", () => {
  it("preserves legacy omission without inventing a channel", () => {
    const modules = new DeterministicDraftGenerator().generate(date);
    expect(resolveOutfitSelectionChannel(modules)).toMatchObject({
      kind: "selected",
      audience: undefined,
      looks: [],
    });
    expect(resolveOutfitSelectionChannel(modules, men.code).kind).toBe("invalid_state");
  });

  it("requires a unique existing channel and returns the draft's canonical audience", () => {
    const modules = new DeterministicDraftGenerator().generate(date, [women, men]);
    expect(resolveOutfitSelectionChannel(modules).kind).toBe("invalid_state");
    expect(resolveOutfitSelectionChannel(modules, men.code)).toMatchObject({
      kind: "selected",
      audience: men,
      looks: [],
    });
    expect(resolveOutfitSelectionChannel(modules, "adult_unknown").kind).toBe("invalid_state");
    modules.audience_channels!.push(structuredClone(modules.audience_channels![1]!));
    expect(resolveOutfitSelectionChannel(modules, men.code).kind).toBe("invalid_state");
  });
});
