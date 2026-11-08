import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import type { components } from "@five/api-contract";
import { isPublicColorBasis } from "@five/api-contract/color-basis";
import { TodayDateRegion } from "../components/today-date-region";
import { DailyDateRegion } from "../components/daily-date-region";
import { parseDailyExperienceViewData } from "./today";
import { toBasisGuideData } from "./basis-guide";

const example = JSON.parse(
  readFileSync(resolve(process.cwd(), "../../docs/api/examples/day-color-basis.json"), "utf8"),
) as { today: components["schemas"]["TodayResponse"] };
const parse = (content = example.today.content) =>
  parseDailyExperienceViewData(
    content,
    example.today.requestContext,
    example.today.publicContentContext,
    content.versions.contentVersion,
  );

describe("public manual color basis", () => {
  it("parses the published response and keeps the original calendar alongside the manual basis", () => {
    const data = parse();
    expect(data).not.toBeNull();
    expect(data?.content.colorBasis).toEqual({
      mode: "manual",
      element: "wood",
      elementLabel: "木",
    });
    expect(data?.content.calendar.dayElement).toBe("earth");
    const guide = toBasisGuideData(data);
    expect(guide?.steps).toHaveLength(4);
    expect(guide?.steps[2]).toMatchObject({ label: "历法日五行", value: "土日" });
    expect(guide?.steps[3]).toMatchObject({ label: "人工配色依据", value: "木" });
  });
  it.each(["today", "daily"])(
    "shows the effective element and manual source in the %s header",
    (kind) => {
      const data = parse();
      if (!data) throw new Error("Invalid public flow fixture");
      render(
        kind === "today" ? <TodayDateRegion today={data} /> : <DailyDateRegion daily={data} />,
      );
      expect(screen.getByRole("heading", { name: "本日配色依据木，人工调整" })).toBeInTheDocument();
      expect(screen.getByText("人工调整配色 · 历法日五行为土")).toBeInTheDocument();
      expect(screen.queryByText(/内部配色决定|basis-http-operator/)).not.toBeInTheDocument();
    },
  );
  it("rejects unknown, contradictory or private fields instead of silently treating them as automatic", () => {
    for (const colorBasis of [
      { mode: "manual", element: "wood", elementLabel: "金" },
      { mode: "automatic", element: "wood", elementLabel: "木" },
      { mode: "manual", element: "wood", elementLabel: "木", actorId: "internal" },
    ])
      expect(
        parse({
          ...example.today.content,
          colorBasis: colorBasis as components["schemas"]["PublicColorBasis"],
        }),
      ).toBeNull();
    expect(
      isPublicColorBasis({
        mode: "manual",
        element: "wood",
        elementLabel: "木",
        reason: "internal",
      }),
    ).toBe(false);
  });
});
