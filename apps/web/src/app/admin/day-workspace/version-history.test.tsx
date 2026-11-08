import { act, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { adminApi, type AdminApiResult, type ContentVersionList } from "../admin-api";
import { DayVersionHistory } from "./version-history";

afterEach(() => vi.restoreAllMocks());
const result = (fortuneDate: string): AdminApiResult<ContentVersionList> => ({
  ok: true,
  response: new Response(),
  data: {
    fortuneDate,
    activeContentVersion: "fd-20260918-r1",
    items: [
      {
        contentVersion: "fd-20260918-r1",
        state: "published",
        lifecycleRevision: 4,
        createdAt: "2026-09-18T06:00:00Z",
        effectiveFrom: null,
        effectiveTo: null,
      },
    ],
  },
});

it("loads only the requested date and discards a late response from the previous date", async () => {
  let resolveOld!: (value: AdminApiResult<ContentVersionList>) => void;
  const old = new Promise<AdminApiResult<ContentVersionList>>((resolve) => {
    resolveOld = resolve;
  });
  vi.spyOn(adminApi, "listContentVersions")
    .mockReturnValueOnce(old)
    .mockResolvedValueOnce(result("2026-09-18"));
  const view = render(<DayVersionHistory fortuneDate="2026-09-17" />);
  view.rerender(<DayVersionHistory fortuneDate="2026-09-18" />);
  const list = await screen.findByRole("list", { name: "2026-09-18 的内容版本" });
  expect(screen.getByRole("link", { name: /查看详情/ })).toHaveAttribute(
    "href",
    "/admin/content/versions/fd-20260918-r1",
  );
  expect(screen.getByText("当前在线")).toBeInTheDocument();
  await act(async () => {
    resolveOld(result("2026-09-17"));
  });
  expect(screen.getByRole("list", { name: "2026-09-18 的内容版本" })).toBe(list);
  expect(screen.queryByRole("list", { name: "2026-09-17 的内容版本" })).not.toBeInTheDocument();
});

it("rejects a mismatched date and allows a fresh read after failure", async () => {
  const read = vi
    .spyOn(adminApi, "listContentVersions")
    .mockResolvedValueOnce(result("2026-09-17"))
    .mockResolvedValueOnce({
      ok: false,
      error: { kind: "api-error", status: 503, requestId: null, retryAfterSeconds: null },
    })
    .mockResolvedValueOnce(result("2026-09-18"));
  render(<DayVersionHistory fortuneDate="2026-09-18" />);
  expect(await screen.findByRole("alert")).toHaveTextContent("不属于当前日期");
  fireEvent.click(screen.getByRole("button", { name: "刷新记录" }));
  await screen.findByRole("alert");
  fireEvent.click(screen.getByRole("button", { name: "刷新记录" }));
  await screen.findByRole("list", { name: "2026-09-18 的内容版本" });
  expect(read).toHaveBeenCalledTimes(3);
});
