import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { components } from "@five/api-contract";
import { afterEach, expect, it, vi } from "vitest";
import { LibraryImageUpload } from "./image-upload";
import { outfitLibraryApi } from "./outfit-library-api";
import type { AdminSession } from "../admin-api";

vi.mock("../use-admin-unauthorized-handler", () => ({
  useAdminUnauthorizedHandler: () => () => false,
}));
const examples = JSON.parse(
  readFileSync(resolve(process.cwd(), "../../docs/api/examples/outfit-library.json"), "utf8"),
) as Record<string, { example: { value: unknown } }>;
const receipt = examples.imageUploadNew!.example
  .value as components["schemas"]["OutfitImageUploadResult"];
const session = { csrfToken: "test-csrf" } as AdminSession;
const ok = (data: typeof receipt) => ({
  ok: true as const,
  data,
  response: new Response(null, { status: 201 }),
});
afterEach(() => vi.restoreAllMocks());
function fill(source = "licensed") {
  const file = new File(["test-image-bytes"], "outfit.png", { type: "image/png" });
  fireEvent.change(screen.getByLabelText("选择图片文件"), { target: { files: [file] } });
  fireEvent.change(screen.getByLabelText("图片说明"), { target: { value: "白色衬衫配黑色长裤" } });
  fireEvent.change(screen.getByLabelText("图片来源"), { target: { value: source } });
  fireEvent.change(screen.getByLabelText("来源说明"), {
    target: { value: "由上传者提供的来源记录" },
  });
  return file;
}
it("requires an explicit source before uploading and records missing rights as pending", async () => {
  const upload = vi.spyOn(outfitLibraryApi, "uploadImage").mockResolvedValue(ok(receipt));
  const classify = vi.fn(async () => null);
  render(<LibraryImageUpload session={session} onBack={vi.fn()} onClassify={classify} />);
  fireEvent.click(screen.getByRole("button", { name: "上传到图库" }));
  expect(upload).not.toHaveBeenCalled();
  const file = fill();
  fireEvent.click(screen.getByRole("button", { name: "上传到图库" }));
  await screen.findByRole("heading", { name: "图片已入库" });
  expect(upload).toHaveBeenCalledOnce();
  const [sent, metadata, options] = upload.mock.calls[0]!;
  expect(sent).toBe(file);
  expect(metadata).toMatchObject({
    sourceType: "licensed",
    generationMethod: "licensed_upload",
    aiLabelStatus: "not_applicable",
    rightsRecordIds: [`pending-upload-${options.key}`],
  });
  expect(metadata).not.toHaveProperty("fortuneDate");
  fireEvent.click(screen.getByRole("button", { name: "继续整理分类" }));
  await waitFor(() => expect(classify).toHaveBeenCalledWith(receipt.asset.assetId));
});
it("freezes an uncertain upload and retries the same file, metadata and idempotency key", async () => {
  const upload = vi
    .spyOn(outfitLibraryApi, "uploadImage")
    .mockResolvedValueOnce({
      ok: false,
      error: { kind: "api-error", status: 0, requestId: null, retryAfterSeconds: null },
    })
    .mockResolvedValueOnce(ok({ ...receipt, reused: true }));
  render(
    <LibraryImageUpload session={session} onBack={vi.fn()} onClassify={vi.fn(async () => null)} />,
  );
  fill();
  fireEvent.click(screen.getByRole("button", { name: "上传到图库" }));
  await screen.findByRole("button", { name: "重试原上传" });
  expect(screen.getByLabelText("选择图片文件")).toBeDisabled();
  expect(screen.getByLabelText("图片说明")).toHaveValue("白色衬衫配黑色长裤");
  fireEvent.click(screen.getByRole("button", { name: "重试原上传" }));
  await screen.findByRole("heading", { name: "已找到图库中的原图片" });
  expect(upload.mock.calls[1]).toEqual(upload.mock.calls[0]);
});
it("requires AI provenance and converts the operator's explicit Shanghai generation time", async () => {
  const upload = vi.spyOn(outfitLibraryApi, "uploadImage").mockResolvedValue(ok(receipt));
  render(
    <LibraryImageUpload session={session} onBack={vi.fn()} onClassify={vi.fn(async () => null)} />,
  );
  fill("ai_generated");
  fireEvent.click(screen.getByRole("button", { name: "上传到图库" }));
  expect(upload).not.toHaveBeenCalled();
  for (const [name, value] of [
    ["声明模型", "gpt-image-2"],
    ["提示词版本", "manual-v1"],
    ["生成记录或重现引用", "local-record-01"],
    ["生成时间（北京时间）", "2026-09-11T16:00"],
  ])
    fireEvent.change(screen.getByLabelText(name!), { target: { value } });
  fireEvent.click(screen.getByRole("button", { name: "上传到图库" }));
  await screen.findByRole("heading", { name: "图片已入库" });
  expect(upload.mock.calls[0]![1]).toMatchObject({
    sourceType: "ai_generated",
    generationMethod: "external_tool",
    declaredModel: "gpt-image-2",
    generatedAt: "2026-09-11T08:00:00.000Z",
    aiLabelStatus: "pending",
  });
});
it("keeps the successful receipt when classification loading fails and does not upload again", async () => {
  const upload = vi.spyOn(outfitLibraryApi, "uploadImage").mockResolvedValue(ok(receipt));
  const classify = vi
    .fn()
    .mockResolvedValueOnce("读取分类失败，请重试。")
    .mockResolvedValueOnce(null);
  render(<LibraryImageUpload session={session} onBack={vi.fn()} onClassify={classify} />);
  fill();
  fireEvent.click(screen.getByRole("button", { name: "上传到图库" }));
  await screen.findByRole("heading", { name: "图片已入库" });
  fireEvent.click(screen.getByRole("button", { name: "继续整理分类" }));
  expect(await screen.findByRole("alert")).toHaveTextContent("读取分类失败");
  fireEvent.click(screen.getByRole("button", { name: "继续整理分类" }));
  await waitFor(() => expect(classify).toHaveBeenCalledTimes(2));
  expect(upload).toHaveBeenCalledOnce();
});
