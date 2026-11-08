import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { useState } from "react";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { AdminApiResult } from "../admin-api";
import type { CorrectionSession } from "../admin-day-image-adapter";
import { DayColorBasisPanel } from "./panel";
import { dayColorBasisApi, type ColorBasisChangeResult } from "./api";

const source = JSON.parse(
  readFileSync(resolve(process.cwd(), "../../docs/api/examples/day-color-basis.json"), "utf8"),
) as {
  before: CorrectionSession;
  after: CorrectionSession;
  change: { result: ColorBasisChangeResult; etag: string };
};
const ok = <T,>(data: T): Extract<AdminApiResult<T>, { ok: true }> => ({
  ok: true,
  data,
  response: new Response(null, { status: 200 }),
});
const failure = (status = 0): Extract<AdminApiResult<never>, { ok: false }> => ({
  ok: false,
  error: { kind: "api-error", status, requestId: null, retryAfterSeconds: null },
});
function mount(initial = source.before, hasUnsavedCopy = false) {
  const changed = vi.fn();
  const onBusy = vi.fn();
  function Harness() {
    const [current, setCurrent] = useState(initial);
    return (
      <DayColorBasisPanel
        fortuneDate={current.workingCopy.fortuneDate}
        shichen="午"
        originalElement="earth"
        fallbackTiers={[]}
        workingCopy={current.workingCopy}
        csrfToken="fixture-csrf"
        disabled={false}
        hasUnsavedCopy={hasUnsavedCopy}
        ensureWorkingCopy={async () => current}
        onSession={setCurrent}
        onSaved={changed}
        onBusy={onBusy}
      />
    );
  }
  return { ...render(<Harness />), changed, onBusy };
}
async function enter(choice = "wood") {
  fireEvent.click(screen.getByRole("button", { name: "调整本日配色" }));
  const input = await screen.findByRole("combobox", { name: "本日配色依据" });
  fireEvent.change(input, { target: { value: choice } });
  fireEvent.change(screen.getByRole("textbox", { name: "修改原因" }), {
    target: { value: "本日调整说明" },
  });
}
afterEach(() => vi.restoreAllMocks());

describe("date color basis editor", () => {
  it("saves a specific basis and presents the server's resulting palette and original fact", async () => {
    vi.spyOn(dayColorBasisApi, "read")
      .mockResolvedValueOnce(ok(source.before))
      .mockResolvedValue(ok(source.after));
    const save = vi.spyOn(dayColorBasisApi, "save").mockResolvedValue(ok(source.change.result));
    const view = mount();
    await enter();
    fireEvent.click(screen.getByRole("button", { name: "保存配色依据" }));
    await waitFor(() => expect(view.changed).toHaveBeenCalledWith(source.change.result));
    expect(save).toHaveBeenCalledWith(
      source.before,
      { mode: "manual", element: "wood", reason: "本日调整说明" },
      "fixture-csrf",
      expect.any(String),
    );
    expect(screen.getByText("木 · 人工指定")).toBeInTheDocument();
    expect(screen.getByText("原始历法五行").nextElementSibling).toHaveTextContent("土");
    expect(screen.queryByRole("combobox", { name: "本日配色依据" })).not.toBeInTheDocument();
  });

  it("reuses the same intent after an uncertain failure and preserves the typed reason", async () => {
    vi.spyOn(dayColorBasisApi, "read")
      .mockResolvedValueOnce(ok(source.before))
      .mockResolvedValue(ok(source.after));
    const save = vi
      .spyOn(dayColorBasisApi, "save")
      .mockResolvedValueOnce(failure())
      .mockResolvedValue(ok(source.change.result));
    const view = mount();
    await enter();
    fireEvent.click(screen.getByRole("button", { name: "保存配色依据" }));
    await waitFor(() => expect(screen.getByRole("button", { name: "保存配色依据" })).toBeEnabled());
    expect(screen.getByRole("textbox", { name: "修改原因" })).toHaveValue("本日调整说明");
    fireEvent.click(screen.getByRole("button", { name: "保存配色依据" }));
    await waitFor(() => expect(view.changed).toHaveBeenCalledOnce());
    expect(save.mock.calls[0]).toEqual(save.mock.calls[1]);
  });

  it("only re-reads an acknowledged save whose updated snapshot could not be loaded", async () => {
    vi.spyOn(dayColorBasisApi, "read")
      .mockResolvedValueOnce(ok(source.before))
      .mockResolvedValueOnce(failure())
      .mockResolvedValue(ok(source.after));
    const save = vi.spyOn(dayColorBasisApi, "save").mockResolvedValue(ok(source.change.result));
    const view = mount();
    await enter();
    fireEvent.click(screen.getByRole("button", { name: "保存配色依据" }));
    fireEvent.click(await screen.findByRole("button", { name: "读取已保存结果" }));
    await waitFor(() => expect(view.changed).toHaveBeenCalledOnce());
    expect(save).toHaveBeenCalledOnce();
  });

  it("requires a fresh read after a conflict while retaining the intended choice and reason", async () => {
    vi.spyOn(dayColorBasisApi, "read")
      .mockResolvedValueOnce(ok(source.before))
      .mockResolvedValue(ok(source.after));
    const save = vi.spyOn(dayColorBasisApi, "save").mockResolvedValue(failure(412));
    mount();
    await enter();
    fireEvent.click(screen.getByRole("button", { name: "保存配色依据" }));
    fireEvent.click(await screen.findByRole("button", { name: "读取最新内容" }));
    await screen.findByText("已读取最新内容，选项与修改原因已保留，请核对后再保存。");
    expect(screen.getByRole("combobox", { name: "本日配色依据" })).toHaveValue("wood");
    expect(screen.getByRole("textbox", { name: "修改原因" })).toHaveValue("本日调整说明");
    fireEvent.click(screen.getByRole("button", { name: "保存配色依据" }));
    await waitFor(() => expect(save).toHaveBeenCalledTimes(2));
    expect(save.mock.calls[1]![0].etag).toBe(source.after.etag);
    expect(save.mock.calls[1]![3]).not.toBe(save.mock.calls[0]![3]);
  });

  it("uses the restore command without inventing an automatic element", async () => {
    vi.spyOn(dayColorBasisApi, "read").mockResolvedValue(ok(source.after));
    const save = vi.spyOn(dayColorBasisApi, "save").mockResolvedValue(failure());
    mount(source.after);
    await enter("automatic");
    fireEvent.click(screen.getByRole("button", { name: "保存配色依据" }));
    await waitFor(() => expect(save).toHaveBeenCalledOnce());
    expect(save.mock.calls[0]![1]).toEqual({ mode: "automatic", reason: "本日调整说明" });
  });

  it("keeps unsubmitted copy edits from being silently replaced by a basis change", () => {
    const save = vi.spyOn(dayColorBasisApi, "save");
    mount(source.before, true);
    expect(screen.getByRole("button", { name: "调整本日配色" })).toBeDisabled();
    expect(screen.getByText(/请先保存或撤销未保存的文案/)).toBeInTheDocument();
    expect(save).not.toHaveBeenCalled();
  });

  it("does not apply a late result to a page that has already been left", async () => {
    vi.spyOn(dayColorBasisApi, "read").mockResolvedValue(ok(source.before));
    let finish!: (result: Awaited<ReturnType<typeof dayColorBasisApi.save>>) => void;
    vi.spyOn(dayColorBasisApi, "save").mockImplementation(
      () =>
        new Promise((resolve) => {
          finish = resolve;
        }),
    );
    const view = mount();
    await enter();
    fireEvent.click(screen.getByRole("button", { name: "保存配色依据" }));
    view.unmount();
    await act(async () => finish(ok(source.change.result)));
    expect(view.changed).not.toHaveBeenCalled();
  });
});
