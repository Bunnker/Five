import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { components } from "@five/api-contract";
import { afterEach, expect, it, vi } from "vitest";
import { ImageInspections } from "./image-inspections";
import { outfitLibraryApi } from "./outfit-library-api";
import type { AdminSession } from "../admin-api";
import { ImageEditor } from "./library-forms";
import type { InspectionHistory, InspectionReview } from "./image-inspection-form";

const unauthorized = vi.hoisted(() => vi.fn(() => false));
vi.mock("../use-admin-unauthorized-handler", () => ({
  useAdminUnauthorizedHandler: () => unauthorized,
}));
const examples = JSON.parse(
  readFileSync(resolve(process.cwd(), "../../docs/api/examples/outfit-library.json"), "utf8"),
) as Record<string, { example: { value: unknown } }>;
const sample = examples.inspectionHistory!.example.value as InspectionHistory;
const session = { csrfToken: "test-csrf" } as AdminSession;
const ok = <T,>(data: T, etag = '"inspection-read-1"') => ({
  ok: true as const,
  data,
  response: new Response(null, { status: 200, headers: { ETag: etag } }),
});
function saved(review: InspectionReview, revision = 2) {
  return {
    ...structuredClone(sample.latest!),
    inspectionId: `inspection-${revision}`,
    revision,
    review,
  };
}
afterEach(() => vi.restoreAllMocks());
function mount() {
  return render(
    <ImageInspections
      assetId={sample.assetId}
      session={session}
      onChanged={vi.fn()}
      onState={vi.fn()}
    />,
  );
}

it("saves only the operator's partial checks and displays the returned history", async () => {
  vi.spyOn(outfitLibraryApi, "inspections").mockResolvedValue(ok(sample));
  const write = vi
    .spyOn(outfitLibraryApi, "appendInspection")
    .mockImplementation(async (_assetId, review) => ok(saved(review), '"inspection-read-2"'));
  mount();
  const field = await screen.findByRole("combobox", { name: "衣物与人物完整" });
  fireEvent.change(field, { target: { value: "passed" } });
  fireEvent.change(screen.getByLabelText("本次检查备注"), {
    target: { value: "已核对衣物，其余稍后检查" },
  });
  fireEvent.click(screen.getByRole("button", { name: "保存本次检查" }));
  await screen.findByText(/检查记录已保存/);
  expect(write).toHaveBeenCalledOnce();
  expect(write.mock.calls[0]![1]).toMatchObject({
    checks: { garmentAndPersonIntegrity: "passed", rightsAndIdentityRisk: "pending" },
    rightsStatus: "pending",
    notes: "已核对衣物，其余稍后检查",
  });
  expect(screen.getByRole("button", { name: "保存本次检查" })).toBeDisabled();
  expect(screen.getByText("第 2 次检查 · 待完成")).toBeInTheDocument();
});
it("keeps failed input and reuses the same operation and revision until an uncertain save is confirmed", async () => {
  vi.spyOn(outfitLibraryApi, "inspections").mockResolvedValue(ok(sample));
  const write = vi
    .spyOn(outfitLibraryApi, "appendInspection")
    .mockResolvedValueOnce({
      ok: false,
      error: { kind: "api-error", status: 0, requestId: null, retryAfterSeconds: null },
    })
    .mockImplementationOnce(async (_id, review) => ok(saved(review), '"inspection-read-2"'));
  mount();
  await screen.findByLabelText("本次检查备注");
  fireEvent.change(screen.getByLabelText("本次检查备注"), { target: { value: "断线后仍保留" } });
  fireEvent.click(screen.getByRole("button", { name: "保存本次检查" }));
  await screen.findByRole("button", { name: "重试原检查保存" });
  expect(screen.getByLabelText("本次检查备注")).toHaveValue("断线后仍保留");
  expect(screen.getByRole("button", { name: "读取最新检查" })).toBeDisabled();
  fireEvent.click(screen.getByRole("button", { name: "重试原检查保存" }));
  await screen.findByText(/检查记录已保存/);
  expect(write.mock.calls[1]).toEqual(write.mock.calls[0]);
});
it("refreshes after a conflict while preserving dirty fields and accepting clean remote fields", async () => {
  const next = structuredClone(sample);
  next.revision = 2;
  next.latest = saved(
    {
      ...sample.latest!.review,
      checks: { ...sample.latest!.review.checks, mobileAndWechatPreview: "passed" },
    },
    2,
  );
  next.items = [next.latest!, ...sample.items];
  vi.spyOn(outfitLibraryApi, "inspections")
    .mockResolvedValueOnce(ok(sample))
    .mockResolvedValueOnce(ok(next, '"inspection-read-2"'));
  const write = vi
    .spyOn(outfitLibraryApi, "appendInspection")
    .mockResolvedValueOnce({
      ok: false,
      error: { kind: "api-error", status: 412, requestId: null, retryAfterSeconds: null },
    })
    .mockImplementationOnce(async (_id, review) => ok(saved(review, 3), '"inspection-read-3"'));
  mount();
  await screen.findByLabelText("本次检查备注");
  fireEvent.change(screen.getByLabelText("本次检查备注"), {
    target: { value: "本地尚未保存的检查说明" },
  });
  fireEvent.click(screen.getByRole("button", { name: "保存本次检查" }));
  await screen.findByText(/请先读取最新检查/);
  expect(screen.getByRole("button", { name: "保存本次检查" })).toBeDisabled();
  fireEvent.click(screen.getByRole("button", { name: "读取最新检查" }));
  await waitFor(() =>
    expect(screen.getByRole("combobox", { name: "手机与微信显示" })).toHaveValue("passed"),
  );
  expect(screen.getByLabelText("本次检查备注")).toHaveValue("本地尚未保存的检查说明");
  fireEvent.click(screen.getByRole("button", { name: "保存本次检查" }));
  await screen.findByText(/检查记录已保存/);
  expect(write.mock.calls[1]![2].etag).toBe('"inspection-read-2"');
  expect(write.mock.calls[1]![2].key).not.toBe(write.mock.calls[0]![2].key);
});
it("ignores a late inspection response after another asset is opened", async () => {
  let complete!: (value: ReturnType<typeof ok<InspectionHistory>>) => void;
  vi.spyOn(outfitLibraryApi, "inspections")
    .mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          complete = resolve;
        }),
    )
    .mockResolvedValueOnce(
      ok({
        ...sample,
        assetId: "new-asset",
        source: { ...sample.source, assetId: "new-asset", altText: "新的素材来源" },
        revision: 0,
        latest: null,
        items: [],
      }),
    );
  const props = { session, onChanged: vi.fn(), onState: vi.fn() };
  const view = render(<ImageInspections {...props} assetId={sample.assetId} />);
  view.rerender(<ImageInspections {...props} assetId="new-asset" />);
  await screen.findByText("新的素材来源");
  await act(async () => complete(ok(sample)));
  expect(screen.getByText("新的素材来源")).toBeInTheDocument();
  expect(screen.queryByText(sample.source.altText)).not.toBeInTheDocument();
});
it("preserves the other unsaved form when classification or checks are saved", async () => {
  const image = structuredClone(
    examples.profile!.example.value,
  ) as components["schemas"]["OutfitImageProfile"];
  const history = {
    ...sample,
    assetId: image.assetId,
    source: { ...sample.source, assetId: image.assetId },
    latest: { ...sample.latest!, assetId: image.assetId },
    items: sample.items.map((item) => ({ ...item, assetId: image.assetId })),
  };
  vi.spyOn(outfitLibraryApi, "inspections").mockResolvedValue(ok(history));
  vi.spyOn(outfitLibraryApi, "appendInspection").mockImplementation(async (assetId, review) =>
    ok({ ...saved(review), assetId }),
  );
  const classify = vi
    .spyOn(outfitLibraryApi, "saveImage")
    .mockImplementation(async (_id, definition, confirmed, reuseEnabled) =>
      ok(
        {
          ...image,
          revision: image.revision + 1,
          profile: { ...image.profile!, definition, confirmed, reuseEnabled },
        },
        '"profile-2"',
      ),
    );
  render(
    <ImageEditor
      image={image}
      etag='"profile-1"'
      plans={[]}
      planCursor={null}
      session={session}
      onBack={vi.fn()}
      onChanged={vi.fn()}
    />,
  );
  const note = screen.getByLabelText("分类备注");
  fireEvent.change(note, { target: { value: "尚未保存的分类说明" } });
  fireEvent.click(screen.getByRole("tab", { name: "素材检查" }));
  await screen.findByLabelText("本次检查备注");
  fireEvent.change(screen.getByLabelText("本次检查备注"), { target: { value: "独立保存检查" } });
  fireEvent.click(screen.getByRole("button", { name: "保存本次检查" }));
  await screen.findByText(/检查记录已保存/);
  fireEvent.click(screen.getByRole("tab", { name: "图片分类" }));
  expect(note).toHaveValue("尚未保存的分类说明");
  expect(classify).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("tab", { name: "素材检查" }));
  fireEvent.change(screen.getByLabelText("本次检查备注"), {
    target: { value: "下一步检查备注尚未保存" },
  });
  fireEvent.click(screen.getByRole("tab", { name: "图片分类" }));
  fireEvent.click(screen.getByRole("button", { name: "保存图片分类" }));
  await waitFor(() => expect(classify).toHaveBeenCalledOnce());
  await waitFor(() => expect(screen.getByRole("button", { name: "保存图片分类" })).toBeEnabled());
  fireEvent.click(screen.getByRole("tab", { name: "素材检查" }));
  expect(screen.getByLabelText("本次检查备注")).toHaveValue("下一步检查备注尚未保存");
  expect(screen.getByRole("button", { name: "保存本次检查" })).toBeEnabled();
});
