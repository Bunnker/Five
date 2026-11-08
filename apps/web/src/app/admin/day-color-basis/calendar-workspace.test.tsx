import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import {
  adminApi,
  type AdminApiResult,
  type AdminDayDetail,
  type AdminSession,
} from "../admin-api";
import type { CorrectionSession } from "../admin-day-image-adapter";
import { AdminDayDetailView } from "../admin-operations-ui";
import { outfitLibraryApi, type DaySelection } from "../library/outfit-library-api";
import { AdminCorrectionPhonePreview } from "../content/daily-experience-preview";

const fixture = JSON.parse(
  readFileSync(resolve(process.cwd(), "../../docs/api/examples/admin-calendar-basis.json"), "utf8"),
) as {
  detail: AdminDayDetail;
  session: CorrectionSession;
  selections: Record<string, { etag: string; data: DaySelection }>;
};
const ok = <T,>(data: T, etag: string): AdminApiResult<T> => ({
  ok: true,
  data,
  response: new Response(null, { status: 200, headers: { ETag: etag } }),
});
afterEach(() => vi.restoreAllMocks());

it("keeps the manual-source notice in a text-only editing preview before pictures are ready", () => {
  const basis = JSON.parse(
    readFileSync(resolve(process.cwd(), "../../docs/api/examples/day-color-basis.json"), "utf8"),
  ) as { after: CorrectionSession };
  render(
    <AdminCorrectionPhonePreview
      fortuneDate={basis.after.workingCopy.fortuneDate}
      images={[]}
      modules={basis.after.workingCopy.modules}
      revisionLabel="manual-example"
      onSelectionChange={vi.fn()}
    />,
  );
  expect(screen.getByRole("heading", { name: "本日配色依据木，人工调整" })).toBeInTheDocument();
  expect(screen.getByText("人工配色依据 · 历法日五行为土")).toBeInTheDocument();
  expect(screen.getByText(/本次编辑尚未生效/)).toBeInTheDocument();
});

it("keeps the published palette separate while resuming a saved draft whose replacement images are incomplete", async () => {
  const session: AdminSession = {
    username: "fixture",
    credentialRevision: 1,
    csrfToken: "fixture-csrf",
    issuedAt: "2026-09-18T06:00:00Z",
    idleExpiresAt: "2026-09-18T07:00:00Z",
    absoluteExpiresAt: "2026-09-19T06:00:00Z",
  };
  const open = vi.spyOn(adminApi, "openDayCorrection");
  const apply = vi.spyOn(adminApi, "applyDayCorrection");
  vi.spyOn(adminApi, "getDayCorrection").mockResolvedValue(
    ok(fixture.session.workingCopy, fixture.session.etag),
  );
  vi.spyOn(outfitLibraryApi, "daySelection").mockImplementation(async (_id, slot) =>
    ok(fixture.selections[slot]!.data, fixture.selections[slot]!.etag),
  );
  render(<AdminDayDetailView detail={fixture.detail} session={session} />);
  const banner = screen.getByRole("region", { name: "未生效编辑" });
  expect(banner).toHaveTextContent("展示版本：木 · 人工配色");
  expect(banner).toHaveTextContent("有未生效编辑 · 土 · 系统配色");
  fireEvent.click(screen.getByRole("button", { name: "继续未生效编辑" }));
  const preview = await screen.findByRole("region", { name: "本次编辑预览" });
  expect(within(preview).getByRole("heading", { name: "当日土日" })).toBeInTheDocument();
  const colors = within(preview).getByRole("list", { name: "大吉颜色" });
  for (const name of ["白色", "乳白", "银色", "金色", "浅色系"])
    expect(colors).toHaveTextContent(name);
  expect(colors).not.toHaveTextContent("红色");
  expect(banner).toHaveTextContent("展示版本：木 · 人工配色");
  expect(open).not.toHaveBeenCalled();
  expect(screen.getByRole("region", { name: "保存并生效" })).toHaveTextContent("本次已选配图 0/3");
  fireEvent.click(screen.getByRole("tab", { name: "文案编辑" }));
  expect(screen.getByRole("textbox", { name: "大吉颜色说明" })).toHaveValue(
    fixture.session.workingCopy.modules.calendar_algorithm!.tiers[0]!.explanation,
  );
  fireEvent.click(screen.getByRole("button", { name: "保存修改" }));
  expect(apply).not.toHaveBeenCalled();
  expect(banner).toHaveTextContent("展示版本：木 · 人工配色");
});
