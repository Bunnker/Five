import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import {
  adminApi,
  type AdminApiResult,
  type AdminDayDetail,
  type AdminSession,
} from "../admin-api";
import type { CorrectionSession } from "../admin-day-image-adapter";
import { AdminDayDetailView } from "../admin-operations-ui";
import {
  outfitLibraryApi,
  type DaySelection,
  type OutfitAudience,
} from "../library/outfit-library-api";

const fixture = JSON.parse(
  readFileSync(resolve(process.cwd(), "../../docs/api/examples/admin-calendar-basis.json"), "utf8"),
) as {
  detail: AdminDayDetail;
  session: CorrectionSession;
  selections: Record<string, { etag: string; data: DaySelection }>;
};
const audiences: OutfitAudience[] = [
  { code: "adult_women", label: "成年女性" },
  { code: "adult_men", label: "成年男性" },
];
const session: AdminSession = {
  username: "fixture",
  credentialRevision: 1,
  csrfToken: "fixture-csrf",
  issuedAt: "2026-09-18T06:00:00Z",
  idleExpiresAt: "2026-09-18T07:00:00Z",
  absoluteExpiresAt: "2026-09-19T06:00:00Z",
};
function ok<T>(data: T): Extract<AdminApiResult<T>, { ok: true }> {
  return {
    ok: true,
    data,
    response: new Response(null, { status: 200, headers: { ETag: fixture.session.etag } }),
  };
}
function workingCopy() {
  const copy = structuredClone(fixture.session.workingCopy);
  copy.modules.audience_channels = audiences.map((audience) => ({
    audience,
    copy_and_formula: {
      ...structuredClone(copy.modules.copy_and_formula!),
      outfitFormulas: copy.modules.copy_and_formula!.outfitFormulas.map((formula) => ({
        ...structuredClone(formula),
        audience,
        title: `${audience.label} ${formula.title}`,
        formulaId: `${formula.formulaId}-${audience.code}`,
        lookIds: formula.lookIds.map((id) => `${id}-${audience.code}`),
      })),
    },
    visual_and_rights: {
      assetManifestVersion: "pending-channel-selection-v1",
      assets: [],
      looks: [],
      rightsRecords: [],
    },
  }));
  return copy;
}
function choice(audience: OutfitAudience, slot: DaySelection["imageSlot"]): DaySelection {
  const data = structuredClone(fixture.selections[slot]!.data);
  data.audience = audience;
  data.currentUse = null;
  data.candidates = [data.candidates[0]!];
  data.nextCursor = null;
  const candidate = data.candidates[0]!;
  candidate.hardEligible = true;
  candidate.reasons = [];
  candidate.assetId = `asset-${audience.code}-${slot}`;
  candidate.previewUrl = `/admin/api/v1/image-assets/${candidate.assetId}/preview`;
  candidate.requiresGeneration = false;
  candidate.imageOrigin = "library";
  candidate.plan.definition.audience = audience;
  candidate.plan.definition.name = `${audience.label}独立搭配`;
  return data;
}
afterEach(() => vi.restoreAllMocks());

it("selects a real draft channel and discards the previous channel's late candidates", async () => {
  const copy = workingCopy();
  vi.spyOn(adminApi, "getDayCorrection").mockResolvedValue(ok(copy));
  const oldImageRead = vi.spyOn(adminApi, "listDraftImages");
  let resolveWomen!: (value: ReturnType<typeof ok<DaySelection>>) => void;
  const womenPending = new Promise<ReturnType<typeof ok<DaySelection>>>((resolve) => {
    resolveWomen = resolve;
  });
  const read = vi
    .spyOn(outfitLibraryApi, "daySelection")
    .mockImplementation(async (_id, slot, filters) => {
      const audience = audiences.find((item) => item.code === filters?.audience)!;
      if (!audience) throw new Error("Channel draft must include an explicit audience");
      if (filters?.limit === 20 && audience.code === "adult_women") return womenPending;
      return ok(choice(audience, slot));
    });
  render(<AdminDayDetailView detail={fixture.detail} session={session} />);
  fireEvent.click(screen.getByRole("button", { name: "继续未生效编辑" }));
  const selector = await screen.findByRole("group", { name: "穿搭频道" });
  expect(within(selector).getByRole("button", { name: "女装" })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  expect(within(selector).getByRole("button", { name: "男装" })).toHaveAttribute(
    "aria-pressed",
    "false",
  );
  fireEvent.click(screen.getAllByRole("button", { name: "换搭配" })[0]!);
  await waitFor(() =>
    expect(read).toHaveBeenCalledWith(copy.correctionId, "required_primary", {
      limit: 20,
      audience: "adult_women",
    }),
  );
  fireEvent.click(within(selector).getByRole("button", { name: "男装" }));
  expect(await screen.findByRole("heading", { name: "成年男性独立搭配" })).toBeInTheDocument();
  await act(async () => resolveWomen(ok(choice(audiences[0]!, "required_primary"))));
  expect(screen.queryByRole("heading", { name: "成年女性独立搭配" })).not.toBeInTheDocument();
  expect(within(selector).getByRole("button", { name: "男装" })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  const preview = within(screen.getByRole("region", { name: "本次编辑预览" }));
  expect(preview.queryByText(/成年女性/u)).not.toBeInTheDocument();
  expect(preview.getAllByText(/成年男性/u).length).toBeGreaterThan(0);
  expect(read.mock.calls.every(([, , filters]) => filters?.audience !== undefined)).toBe(true);
  expect(oldImageRead).not.toHaveBeenCalled();
});

it("keeps the selected channel explicit while saving and passes it to the whole-plan write", async () => {
  const copy = workingCopy();
  vi.spyOn(adminApi, "getDayCorrection").mockResolvedValue(ok(copy));
  vi.spyOn(outfitLibraryApi, "daySelection").mockImplementation(async (_id, slot, filters) =>
    ok(
      choice(
        audiences.find((item) => item.code === filters?.audience)!,
        slot,
      ),
    ),
  );
  const write = vi
    .spyOn(outfitLibraryApi, "selectDay")
    .mockReturnValue(new Promise(() => undefined));
  render(<AdminDayDetailView detail={fixture.detail} session={session} />);
  fireEvent.click(screen.getByRole("button", { name: "继续未生效编辑" }));
  const selector = await screen.findByRole("group", { name: "穿搭频道" });
  fireEvent.click(within(selector).getByRole("button", { name: "男装" }));
  fireEvent.click(screen.getAllByRole("button", { name: "换搭配" })[0]!);
  await screen.findByRole("heading", { name: "成年男性独立搭配" });
  fireEvent.click(screen.getByRole("button", { name: "采用这套图文" }));
  expect(write).toHaveBeenCalledWith(
    copy.correctionId,
    "required_primary",
    expect.objectContaining({ audience: audiences[1] }),
    expect.anything(),
  );
  expect(within(selector).getByRole("button", { name: "女装" })).toBeDisabled();
  expect(within(selector).getByRole("button", { name: "男装" })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
});
