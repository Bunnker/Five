import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import {
  adminApi,
  type AdminApiResult,
  type AdminDayDetail,
  type AdminSession,
  type DayCorrectionPatchResult,
} from "../admin-api";
import type { CorrectionSession } from "../admin-day-image-adapter";
import { AdminDayDetailView } from "../admin-operations-ui";
import { outfitLibraryApi, type DaySelection } from "../library/outfit-library-api";

const fixture = JSON.parse(
  readFileSync(resolve(process.cwd(), "../../docs/api/examples/admin-calendar-basis.json"), "utf8"),
) as {
  detail: AdminDayDetail;
  session: CorrectionSession;
  selections: Record<string, { etag: string; data: DaySelection }>;
};
const session: AdminSession = {
  username: "fixture",
  credentialRevision: 1,
  csrfToken: "fixture-csrf",
  issuedAt: "2026-09-18T06:00:00Z",
  idleExpiresAt: "2026-09-18T07:00:00Z",
  absoluteExpiresAt: "2026-09-19T06:00:00Z",
};
const ok = <T,>(data: T, etag: string): AdminApiResult<T> => ({
  ok: true,
  data,
  response: new Response(null, { status: 200, headers: { ETag: etag } }),
});
afterEach(() => vi.restoreAllMocks());

function savedSession(explanation: string, share?: string): CorrectionSession {
  const copy = structuredClone(fixture.session);
  copy.workingCopy.draftRevision += share === undefined ? 1 : 2;
  copy.etag = `"correction:${copy.workingCopy.correctionRevision}|draft:${copy.workingCopy.draftRevision}"`;
  copy.workingCopy.modules.calendar_algorithm!.tiers[0]!.explanation = explanation;
  if (share !== undefined) copy.workingCopy.modules.copy_and_formula!.share.copyText = share;
  return copy;
}
function patchResult(
  copy: CorrectionSession,
  moduleCode: DayCorrectionPatchResult["moduleCode"] = "calendar_algorithm",
) {
  return ok<DayCorrectionPatchResult>(
    {
      correctionId: copy.workingCopy.correctionId,
      fortuneDate: copy.workingCopy.fortuneDate,
      correctionRevision: copy.workingCopy.correctionRevision,
      draftRevision: copy.workingCopy.draftRevision,
      moduleCode,
    },
    copy.etag,
  );
}
function mockReads() {
  vi.spyOn(outfitLibraryApi, "daySelection").mockImplementation(async (_id, slot) =>
    ok(fixture.selections[slot]!.data, fixture.selections[slot]!.etag),
  );
  return vi
    .spyOn(adminApi, "getDayCorrection")
    .mockResolvedValue(ok(fixture.session.workingCopy, fixture.session.etag));
}

it("saves text with zero images, previews unsaved text, and restores saved input without publishing", async () => {
  const read = mockReads();
  const open = vi.spyOn(adminApi, "openDayCorrection");
  const apply = vi.spyOn(adminApi, "applyDayCorrection");
  const saved = savedSession("先整理白色通勤穿法，图片稍后补充。");
  const patch = vi.spyOn(adminApi, "patchDayCorrection").mockImplementation(async () => {
    read.mockResolvedValue(ok(saved.workingCopy, saved.etag));
    return patchResult(saved);
  });
  const view = render(<AdminDayDetailView detail={fixture.detail} session={session} />);
  fireEvent.click(screen.getByRole("button", { name: "继续未生效编辑" }));
  await screen.findByRole("region", { name: "本次编辑预览" });
  fireEvent.click(screen.getByRole("tab", { name: "文案编辑" }));
  fireEvent.change(screen.getByRole("textbox", { name: "大吉颜色说明" }), {
    target: { value: "先整理白色通勤穿法，图片稍后补充。" },
  });
  const preview = within(screen.getByRole("region", { name: "本次编辑预览" }));
  expect(preview.getByText("先整理白色通勤穿法，图片稍后补充。")).toBeInTheDocument();
  expect(preview.getByText(/尚未保存的文案/)).toBeInTheDocument();
  const save = screen.getByRole("button", { name: "保存修改" });
  expect(save).toBeEnabled();
  fireEvent.click(save);
  expect(await screen.findByText(/已保留编辑内容/)).toBeInTheDocument();
  expect(patch).toHaveBeenCalledWith(
    expect.objectContaining({
      etag: fixture.session.etag,
      command: {
        kind: "set_tier_explanation",
        tierCode: "da_ji",
        explanation: "先整理白色通勤穿法，图片稍后补充。",
      },
    }),
  );
  expect(save).toBeDisabled();
  expect(screen.getByRole("region", { name: "保存并生效" })).toHaveTextContent("本次已选配图 0/3");
  expect(screen.getByRole("region", { name: "未生效编辑" })).toHaveTextContent(
    "展示版本：木 · 人工配色",
  );
  expect(apply).not.toHaveBeenCalled();
  expect(open).not.toHaveBeenCalled();
  view.unmount();
  render(<AdminDayDetailView detail={fixture.detail} session={session} />);
  fireEvent.click(screen.getByRole("tab", { name: "文案编辑" }));
  fireEvent.click(screen.getByRole("button", { name: "继续未生效编辑" }));
  await waitFor(() =>
    expect(screen.getByRole("textbox", { name: "大吉颜色说明" })).toHaveValue(
      "先整理白色通勤穿法，图片稍后补充。",
    ),
  );
  expect(screen.getAllByRole("button", { name: "保存修改" })).toHaveLength(1);
  expect(patch).toHaveBeenCalledTimes(1);
});

it("keeps the failed field dirty after partial saving and retries only that field with the latest revision", async () => {
  const read = mockReads();
  const apply = vi.spyOn(adminApi, "applyDayCorrection");
  const first = savedSession("已经保存的说明");
  const second = savedSession("已经保存的说明", "尚待保存的分享文案");
  const patch = vi
    .spyOn(adminApi, "patchDayCorrection")
    .mockImplementationOnce(async () => {
      read.mockResolvedValue(ok(first.workingCopy, first.etag));
      return patchResult(first);
    })
    .mockResolvedValueOnce({
      ok: false,
      error: {
        kind: "api-error",
        status: 503,
        requestId: "test-copy-save",
        retryAfterSeconds: null,
      },
    })
    .mockImplementationOnce(async () => {
      read.mockResolvedValue(ok(second.workingCopy, second.etag));
      return patchResult(second, "copy_and_formula");
    });
  render(<AdminDayDetailView detail={fixture.detail} session={session} />);
  fireEvent.click(screen.getByRole("button", { name: "继续未生效编辑" }));
  await screen.findByRole("region", { name: "本次编辑预览" });
  fireEvent.click(screen.getByRole("tab", { name: "文案编辑" }));
  fireEvent.change(screen.getByRole("textbox", { name: "大吉颜色说明" }), {
    target: { value: "已经保存的说明" },
  });
  fireEvent.change(screen.getByRole("textbox", { name: "分享文案" }), {
    target: { value: "尚待保存的分享文案" },
  });
  fireEvent.click(screen.getByRole("button", { name: "保存修改" }));
  await screen.findByRole("alert");
  expect(screen.getByRole("textbox", { name: "大吉颜色说明" })).toHaveValue("已经保存的说明");
  expect(screen.getByRole("textbox", { name: "分享文案" })).toHaveValue("尚待保存的分享文案");
  fireEvent.click(screen.getByRole("button", { name: "保存修改" }));
  await screen.findByText(/已保留编辑内容/);
  expect(patch).toHaveBeenCalledTimes(3);
  expect(patch.mock.calls[2]?.[0]).toMatchObject({
    etag: first.etag,
    command: { kind: "set_share_copy", copyText: "尚待保存的分享文案" },
  });
  expect(apply).not.toHaveBeenCalled();
});

it("opens saved modules explicitly when no public preview exists and does not invent blank fields", async () => {
  mockReads();
  const open = vi
    .spyOn(adminApi, "openDayCorrection")
    .mockResolvedValue(ok(fixture.session.workingCopy, fixture.session.etag));
  const detail = structuredClone(fixture.detail);
  detail.preview = null;
  detail.summary.pendingCorrection = null;
  detail.editableSelectionKeys = [
    "image.required_primary",
    "image.required_alternative",
    "image.optional",
  ];
  render(<AdminDayDetailView detail={detail} session={session} />);
  expect(screen.queryByRole("textbox")).not.toBeInTheDocument();
  expect(open).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("tab", { name: "文案编辑" }));
  fireEvent.click(screen.getByRole("button", { name: "开始编辑文案" }));
  fireEvent.click(await screen.findByRole("tab", { name: "文案编辑" }));
  expect(await screen.findByRole("textbox", { name: "大吉颜色说明" })).toHaveValue(
    fixture.session.workingCopy.modules.calendar_algorithm!.tiers[0]!.explanation,
  );
  expect(screen.getByRole("textbox", { name: "分享文案" })).toHaveValue(
    fixture.session.workingCopy.modules.copy_and_formula!.share.copyText,
  );
  expect(open).toHaveBeenCalledTimes(1);
  expect(screen.getAllByRole("textbox")).toHaveLength(14);
});

it("preserves unsaved copy across four tabs and keeps the display snapshot separate from editing", async () => {
  const open = vi.spyOn(adminApi, "openDayCorrection");
  const patch = vi.spyOn(adminApi, "patchDayCorrection");
  const versions = vi.spyOn(adminApi, "listContentVersions").mockResolvedValue(
    ok(
      {
        fortuneDate: fixture.detail.summary.fortuneDate,
        activeContentVersion: null,
        items: [],
      },
      '"history"',
    ),
  );
  render(<AdminDayDetailView detail={fixture.detail} session={session} />);
  expect(screen.getByRole("tab", { name: "穿搭配图" })).toHaveAttribute("aria-selected", "true");
  expect(versions).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("tab", { name: "文案编辑" }));
  const field = screen.getByRole("textbox", { name: "大吉颜色说明" });
  const before = (field as HTMLTextAreaElement).value;
  fireEvent.change(field, { target: { value: "测试跨标签保留的穿衣建议" } });
  const preview = within(screen.getByLabelText("用户端结果预览"));
  expect(preview.getByText("测试跨标签保留的穿衣建议")).toBeInTheDocument();
  fireEvent.click(preview.getByRole("button", { name: "当前展示" }));
  expect(preview.queryByText("测试跨标签保留的穿衣建议")).not.toBeInTheDocument();
  expect(preview.getAllByText(before).length).toBeGreaterThan(0);
  fireEvent.click(screen.getByRole("tab", { name: "配色依据" }));
  expect(screen.getByRole("region", { name: "本日配色依据" })).toBeInTheDocument();
  fireEvent.click(screen.getByRole("tab", { name: "穿搭配图" }));
  expect(screen.getByRole("article", { name: "主方案" })).toBeInTheDocument();
  fireEvent.click(screen.getByRole("tab", { name: "版本记录" }));
  await screen.findByText("该日期还没有已提交版本，未生效编辑不会显示为历史版本。");
  expect(versions).toHaveBeenCalledExactlyOnceWith(fixture.detail.summary.fortuneDate);
  fireEvent.click(screen.getByRole("tab", { name: "文案编辑" }));
  expect(screen.getByRole("textbox", { name: "大吉颜色说明" })).toBe(field);
  expect(field).toHaveValue("测试跨标签保留的穿衣建议");
  fireEvent.click(preview.getByRole("button", { name: "本次修改" }));
  expect(preview.getByText("测试跨标签保留的穿衣建议")).toBeInTheDocument();
  expect(preview.getByText(/包含尚未保存的输入/)).toBeInTheDocument();
  expect(open).not.toHaveBeenCalled();
  expect(patch).not.toHaveBeenCalled();
});

it("labels an unpublished baseline as a draft instead of current public content", () => {
  const detail = structuredClone(fixture.detail);
  detail.previewSource = "draft";
  render(<AdminDayDetailView detail={detail} session={session} />);
  const preview = within(screen.getByLabelText("用户端结果预览"));
  expect(preview.getByRole("button", { name: "待补齐内容" })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  expect(preview.getByText("尚未补齐的编辑内容，补齐后保存即可查看。")).toBeInTheDocument();
  expect(preview.queryByRole("button", { name: "当前展示" })).not.toBeInTheDocument();
});
