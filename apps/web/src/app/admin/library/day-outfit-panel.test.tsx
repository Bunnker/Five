import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { isOutfitSchema } from "@five/api-contract/outfit-library";
import { adminApi, type AdminApiResult, type DayCorrectionWorkingCopy } from "../admin-api";
import { DayOutfitPanel, DayOutfitMonitor } from "./day-outfit-panel";
import { outfitLibraryApi, type DaySelection, type OutfitAudience } from "./outfit-library-api";

const fixtures = JSON.parse(
  readFileSync(resolve(process.cwd(), "../../docs/api/examples/outfit-library.json"), "utf8"),
) as Record<string, { example: { value: unknown } }>;
function selection(): DaySelection {
  const value = structuredClone(fixtures.selection?.example.value);
  if (!isOutfitSchema("DayOutfitSelection", value)) throw new Error("Invalid selection fixture");
  value.candidates = [value.candidates[0]!];
  value.candidates[0]!.reasons = [];
  value.candidates[0]!.hardEligible = true;
  value.nextCursor = null;
  return value;
}
function selected(generated = false) {
  const value = structuredClone(
    fixtures[generated ? "generationSelectionResult" : "selectionResult"]?.example.value,
  );
  if (!isOutfitSchema("DayOutfitSelectionResult", value))
    throw new Error("Invalid selection result fixture");
  return value;
}
function ok<T>(
  value: T,
  etag = '"dc:first"',
  status = 200,
): Extract<AdminApiResult<T>, { ok: true }> {
  return {
    ok: true,
    data: value,
    response: new Response(JSON.stringify(value), {
      status,
      headers: {
        ETag: etag,
        "Cache-Control": "no-store",
        "Content-Type": "application/json",
        "X-Request-Id": "outfit-ui-test-request",
      },
    }),
  };
}
function channelSelection(audience: OutfitAudience): DaySelection {
  const data = selection();
  data.audience = audience;
  data.currentUse = null;
  for (const candidate of data.candidates) {
    candidate.plan.definition.audience = audience;
    candidate.plan.definition.name = `${audience.label}当日方案`;
  }
  return data;
}
function mount(data = selection(), audience?: OutfitAudience) {
  const read = vi.spyOn(outfitLibraryApi, "daySelection").mockResolvedValue(ok(data));
  const onChanged = vi.fn();
  const onBusy = vi.fn();
  const onClose = vi.fn();
  const view = render(
    <DayOutfitPanel
      correctionId={data.correctionId}
      fortuneDate={data.fortuneDate}
      imageSlot={data.imageSlot}
      csrfToken="test-csrf"
      audience={audience}
      onChanged={onChanged}
      onBusy={onBusy}
      onClose={onClose}
    />,
  );
  return { read, onChanged, onBusy, onClose, ...view };
}
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe("day outfit choice", () => {
  it("uses the requested audience for candidates, the saved intent and the follow-up read", async () => {
    const audience = { code: "adult_men", label: "成年男性" } as const;
    const data = channelSelection(audience);
    const result = selected();
    result.use.audience = audience;
    const write = vi.spyOn(outfitLibraryApi, "selectDay").mockResolvedValue(ok(result));
    const mounted = mount(data, audience);
    await screen.findByRole("heading", { name: "成年男性当日方案" });
    expect(mounted.read).toHaveBeenLastCalledWith(data.correctionId, data.imageSlot, {
      limit: 20,
      audience: "adult_men",
    });
    mounted.read.mockResolvedValue(ok({ ...data, currentUse: result.use }));
    fireEvent.click(screen.getByRole("button", { name: "采用这套图文" }));
    await waitFor(() => expect(mounted.onChanged).toHaveBeenCalledOnce());
    expect(write).toHaveBeenCalledWith(
      data.correctionId,
      data.imageSlot,
      expect.objectContaining({ audience }),
      expect.anything(),
    );
    expect(
      mounted.read.mock.calls.every(([, , filters]) => filters?.audience === audience.code),
    ).toBe(true);
    expect(mounted.onChanged).toHaveBeenCalledWith(expect.objectContaining({ audience }));
  });

  it("rejects a candidate response from another channel instead of letting it be selected", async () => {
    const write = vi.spyOn(outfitLibraryApi, "selectDay");
    mount(channelSelection({ code: "adult_women", label: "成年女性" }), {
      code: "adult_men",
      label: "成年男性",
    });
    expect(await screen.findByRole("alert")).toHaveTextContent("穿搭频道不一致");
    expect(screen.queryByRole("button", { name: "采用这套图文" })).not.toBeInTheDocument();
    expect(write).not.toHaveBeenCalled();
  });

  it("keeps the saved audience captured when a different channel replaces the picker during a delayed write", async () => {
    const women = { code: "adult_women", label: "成年女性" } as const;
    const men = { code: "adult_men", label: "成年男性" } as const;
    const result = selected();
    result.use.audience = women;
    let resolveWrite!: (value: ReturnType<typeof ok<typeof result>>) => void;
    const write = vi.spyOn(outfitLibraryApi, "selectDay").mockReturnValue(
      new Promise((resolve) => {
        resolveWrite = resolve;
      }),
    );
    vi.spyOn(outfitLibraryApi, "daySelection").mockImplementation(async (_id, _slot, filters) =>
      ok(channelSelection(filters?.audience === men.code ? men : women)),
    );
    const changed = vi.fn();
    const panel = (audience: OutfitAudience) => (
      <DayOutfitPanel
        key={audience.code}
        correctionId="correction-001"
        fortuneDate="2026-09-08"
        imageSlot="required_primary"
        audience={audience}
        csrfToken="csrf-fixture"
        onBusy={vi.fn()}
        onChanged={changed}
        onClose={vi.fn()}
      />
    );
    const view = render(panel(women));
    await screen.findByRole("heading", { name: "成年女性当日方案" });
    fireEvent.click(screen.getByRole("button", { name: "采用这套图文" }));
    view.rerender(panel(men));
    await screen.findByRole("heading", { name: "成年男性当日方案" });
    await act(async () => resolveWrite(ok(result)));
    expect(write.mock.calls[0]![2].audience).toEqual(women);
    expect(changed).not.toHaveBeenCalled();
    expect(screen.getByRole("heading", { name: "成年男性当日方案" })).toBeInTheDocument();
  });

  it("saves a pending image visibly as a draft without publishing or implying approval", async () => {
    const data = selection();
    data.candidates[0]!.hardEligible = false;
    data.candidates[0]!.canSavePendingInspection = true;
    data.candidates[0]!.reasons = ["review_incomplete"];
    const result = selected();
    result.use.status = "replacement_required";
    const write = vi.spyOn(outfitLibraryApi, "selectDay").mockResolvedValue(ok(result));
    const publish = vi.spyOn(adminApi, "applyDayCorrection");
    const mounted = mount(data);
    await screen.findByRole("button", { name: "存入草稿，稍后检查" });
    fireEvent.change(screen.getByRole("textbox", { name: "选用说明" }), {
      target: { value: "安排本月草稿" },
    });
    mounted.read.mockResolvedValue(ok({ ...data, currentUse: result.use }));
    fireEvent.click(screen.getByRole("button", { name: "存入草稿，稍后检查" }));
    await waitFor(() => expect(mounted.onChanged).toHaveBeenCalledOnce());
    expect(write).toHaveBeenCalledWith(
      data.correctionId,
      data.imageSlot,
      expect.objectContaining({ savePendingInspection: true, assetId: result.use.assetId }),
      expect.anything(),
    );
    expect(screen.getByRole("button", { name: "已存草稿 · 待检查" })).toBeDisabled();
    expect(publish).not.toHaveBeenCalled();
  });
  it("shows the concrete garments and sends one whole-plan selection without publishing", async () => {
    const data = selection();
    const result = selected();
    const write = vi
      .spyOn(outfitLibraryApi, "selectDay")
      .mockResolvedValue(ok(result, '"dc:next"'));
    const publish = vi.spyOn(adminApi, "applyDayCorrection");
    const t = mount(data);
    await screen.findByRole("heading", { name: "宽松衬衫与直筒裤" });
    expect(screen.getByText("高腰直筒裤")).toBeInTheDocument();
    expect(screen.getByText("黑色")).toBeInTheDocument();
    expect(screen.getByText("白色")).toBeInTheDocument();
    fireEvent.change(screen.getByRole("textbox", { name: "选用说明" }), {
      target: { value: "通勤换一种穿法" },
    });
    t.read.mockResolvedValue(ok({ ...data, currentUse: result.use }, '"dc:next"'));
    fireEvent.click(screen.getByRole("button", { name: "采用这套图文" }));
    await waitFor(() => expect(t.onChanged).toHaveBeenCalledOnce());
    expect(write).toHaveBeenCalledWith(
      data.correctionId,
      data.imageSlot,
      {
        planVersion: result.use.planVersion,
        assetId: result.use.assetId,
        allowRecentReuse: false,
        reason: "通勤换一种穿法",
      },
      expect.objectContaining({ etag: '"dc:first"', csrfToken: "test-csrf" }),
    );
    expect(screen.getByRole("button", { name: "当前已选用" })).toBeDisabled();
    expect(publish).not.toHaveBeenCalled();
  });

  it("reuses the same intent after an uncertain failure and preserves the operator's reason", async () => {
    const write = vi.spyOn(outfitLibraryApi, "selectDay").mockResolvedValue({
      ok: false,
      error: { kind: "api-error", status: 0, requestId: null, retryAfterSeconds: null },
    });
    mount();
    await screen.findByRole("button", { name: "采用这套图文" });
    fireEvent.change(screen.getByRole("textbox", { name: "选用说明" }), {
      target: { value: "保留这条选用说明" },
    });
    fireEvent.click(screen.getByRole("button", { name: "采用这套图文" }));
    await screen.findByRole("alert");
    fireEvent.click(screen.getByRole("button", { name: "采用这套图文" }));
    await waitFor(() => expect(write).toHaveBeenCalledTimes(2));
    expect(write.mock.calls[1]).toEqual(write.mock.calls[0]);
    expect(screen.getByRole("textbox", { name: "选用说明" })).toHaveValue("保留这条选用说明");
  });

  it("requires a refreshed candidate after a revision conflict and never retries the write automatically", async () => {
    const write = vi.spyOn(outfitLibraryApi, "selectDay").mockResolvedValue({
      ok: false,
      error: {
        kind: "api-error",
        status: 412,
        requestId: "conflict-request",
        retryAfterSeconds: null,
      },
    });
    const t = mount();
    await screen.findByRole("button", { name: "采用这套图文" });
    fireEvent.click(screen.getByRole("button", { name: "采用这套图文" }));
    await screen.findByRole("alert");
    expect(screen.getByRole("button", { name: "采用这套图文" })).toBeDisabled();
    t.read.mockResolvedValue(ok(selection(), '"dc:changed"'));
    fireEvent.click(screen.getByRole("button", { name: "刷新候选" }));
    await waitFor(() => expect(screen.getByRole("button", { name: "采用这套图文" })).toBeEnabled());
    expect(write).toHaveBeenCalledOnce();
    fireEvent.click(screen.getByRole("button", { name: "采用这套图文" }));
    await waitFor(() => expect(write).toHaveBeenCalledTimes(2));
    expect(write.mock.calls[1]![3].etag).toBe('"dc:changed"');
    expect(write.mock.calls[1]![3].key).not.toBe(write.mock.calls[0]![3].key);
  });

  it("allows an explicit freshness exception but never enables a hard mismatch", async () => {
    const data = selection();
    data.candidates[0]!.reasons = ["recently_used"];
    const mismatch = structuredClone(data.candidates[0]!);
    mismatch.plan.planVersion = "other-plan";
    mismatch.plan.definition.name = "不适合当日的搭配";
    mismatch.hardEligible = false;
    mismatch.reasons = ["color_mismatch"];
    data.candidates.push(mismatch);
    mount(data);
    await screen.findByRole("button", { name: "采用这套图文" });
    expect(screen.getByRole("button", { name: "采用这套图文" })).toBeDisabled();
    fireEvent.click(screen.getByRole("checkbox", { name: "本次允许采用近期用过或已有预留的方案" }));
    expect(screen.getByRole("button", { name: "采用这套图文" })).toBeEnabled();
    fireEvent.click(screen.getByRole("checkbox", { name: "显示暂不可选的方案" }));
    expect(screen.getAllByRole("button", { name: "采用这套图文" })[1]).toBeDisabled();
  });

  it("reports generation as pending and prevents duplicate generation from the selected card", async () => {
    const data = selection();
    Object.assign(data.candidates[0]!, {
      assetId: null,
      previewUrl: null,
      requiresGeneration: true,
    });
    const result = selected(true);
    const write = vi
      .spyOn(outfitLibraryApi, "selectDay")
      .mockResolvedValue(ok(result, '"dc:pending"', 202));
    const t = mount(data);
    await screen.findByRole("button", { name: "按这套生成" });
    t.read.mockResolvedValue(ok({ ...data, currentUse: result.use }, '"dc:pending"'));
    fireEvent.click(screen.getByRole("button", { name: "按这套生成" }));
    await waitFor(() => expect(t.onChanged).toHaveBeenCalledOnce());
    expect(write.mock.calls[0]![2].assetId).toBeNull();
    expect(screen.getByRole("button", { name: "已选，等待图片" })).toBeDisabled();
    expect(screen.getByRole("status")).toHaveTextContent("已开始准备图片");
  });

  it("validates the queued HTTP response and retains the request safeguards", async () => {
    const result = selected(true);
    const fetcher = vi.fn().mockResolvedValue(ok(result, '"dc:pending"', 202).response);
    vi.stubGlobal("fetch", fetcher);
    const response = await outfitLibraryApi.selectDay(
      "correction-001",
      "required_alternative",
      {
        planVersion: result.use.planVersion!,
        assetId: null,
        allowRecentReuse: false,
        reason: "生成当前方案",
      },
      { csrfToken: "test-csrf", key: "test-generation-key", etag: '"dc:original"' },
    );
    expect(response.ok).toBe(true);
    expect(fetcher).toHaveBeenCalledWith(
      "/admin/api/v1/day-corrections/correction-001/outfits/required_alternative",
      expect.objectContaining({
        method: "PUT",
        credentials: "same-origin",
        cache: "no-store",
        headers: expect.objectContaining({
          "X-CSRF-Token": "test-csrf",
          "If-Match": '"dc:original"',
          "Idempotency-Key": "test-generation-key",
        }),
      }),
    );
  });
});

describe("date outfit monitor", () => {
  it("refreshes the working copy when generation finishes without making another generation request", async () => {
    vi.useFakeTimers();
    const base = selection();
    const pending = selected(true).use;
    let ready = false;
    const read = vi.spyOn(outfitLibraryApi, "daySelection").mockImplementation(async (_id, slot) =>
      ok(
        {
          ...base,
          imageSlot: slot,
          candidates: [],
          currentUse:
            slot === "required_alternative"
              ? { ...pending, revision: ready ? 2 : 1, assetId: ready ? "completed-image" : null }
              : null,
        },
        ready ? '"dc:ready"' : '"dc:pending"',
      ),
    );
    const copy: DayCorrectionWorkingCopy = {
      applyMode: null,
      baselineActiveContentVersion: null,
      correctionId: base.correctionId,
      correctionRevision: 2,
      createdAt: "2026-09-08T00:00:00Z",
      draftId: base.draftId,
      draftRevision: 3,
      fortuneDate: base.fortuneDate,
      modules: {
        calendar_algorithm: null,
        copy_and_formula: null,
        visual_and_rights: null,
        poster_consistency: null,
      },
      sourceContentVersion: null,
      status: "open",
      submittedContentVersion: null,
      updatedAt: "2026-09-08T00:00:00Z",
    };
    vi.spyOn(adminApi, "getDayCorrection").mockImplementation(async () =>
      ok({ ...copy, draftRevision: ready ? 4 : 3 }, ready ? '"dc:ready"' : '"dc:pending"'),
    );
    vi.spyOn(adminApi, "getDayCorrectionImageStatus").mockResolvedValue(
      ok({ correctionRevision: 2, draftRevision: 3, job: null, candidate: null }),
    );
    const generate = vi.spyOn(outfitLibraryApi, "selectDay");
    const onState = vi.fn();
    const onRefresh = vi.fn();
    const view = render(
      <DayOutfitMonitor
        correctionId={base.correctionId}
        signal={0}
        paused={false}
        hasTrackedPlan
        onState={onState}
        onRefresh={onRefresh}
      />,
    );
    await act(async () => {
      await vi.advanceTimersByTimeAsync(0);
    });
    expect(onState).toHaveBeenLastCalledWith(
      expect.objectContaining({
        required_alternative: expect.objectContaining({ status: "pending" }),
      }),
    );
    ready = true;
    await act(async () => {
      await vi.advanceTimersByTimeAsync(2500);
    });
    expect(onState).toHaveBeenLastCalledWith(
      expect.objectContaining({
        required_alternative: expect.objectContaining({ status: "ready" }),
      }),
    );
    expect(onRefresh).toHaveBeenLastCalledWith(
      expect.objectContaining({ workingCopy: expect.objectContaining({ draftRevision: 4 }) }),
    );
    expect(generate).not.toHaveBeenCalled();
    const count = read.mock.calls.length;
    view.unmount();
    await vi.advanceTimersByTimeAsync(30000);
    expect(read).toHaveBeenCalledTimes(count);
  });
});
