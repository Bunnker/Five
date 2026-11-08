import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { isOutfitSchema } from "@five/api-contract/outfit-library";
import { adminApi, type AdminApiResult, type AdminSession } from "../admin-api";
import { AdminSessionProvider } from "../admin-session-context";
import { OutfitLibraryScreen } from "./library-screen";
import { outfitLibraryApi } from "./outfit-library-api";

const routing = vi.hoisted(() => ({ push: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => routing }));

const examples = JSON.parse(
  readFileSync(resolve(process.cwd(), "../../docs/api/examples/outfit-library.json"), "utf8"),
) as Record<string, { example: { value: unknown } }>;
function page(name: string, nextCursor: string | null = null) {
  const value = structuredClone(examples.images?.example.value);
  if (!isOutfitSchema("OutfitImageProfilePage", value) || !value.items[0]?.profile)
    throw new Error("Invalid image fixture");
  const first = value.items[0];
  first.assetId = name;
  first.profile!.definition.parts[0]!.itemName = name;
  value.items = [first];
  value.nextCursor = nextCursor;
  return value;
}
function ok<T>(data: T): Extract<AdminApiResult<T>, { ok: true }> {
  return { ok: true, data, response: new Response(null, { status: 200 }) };
}
function mount() {
  const session: AdminSession = {
    username: "maintainer",
    credentialRevision: 1,
    csrfToken: "test-csrf",
    issuedAt: new Date().toISOString(),
    absoluteExpiresAt: new Date(Date.now() + 12 * 3600000).toISOString(),
    idleExpiresAt: new Date(Date.now() + 1800000).toISOString(),
  };
  vi.spyOn(adminApi, "getSession").mockResolvedValue(ok(session));
  return render(
    <AdminSessionProvider>
      <OutfitLibraryScreen initialTab="images" />
    </AdminSessionProvider>,
  );
}
function choose(label: string, value: string) {
  fireEvent.change(screen.getByRole("combobox", { name: label }), {
    target: { value },
  });
}
afterEach(() => vi.restoreAllMocks());

describe("image catalogue operator workflow", () => {
  it("opens global upload from the gallery and continues into the original classification editor", async () => {
    vi.spyOn(outfitLibraryApi, "images").mockResolvedValue(ok({ items: [], nextCursor: null }));
    const receipt = examples.imageUploadNew!.example.value;
    if (!isOutfitSchema("OutfitImageUploadResult", receipt))
      throw new Error("Invalid upload fixture");
    vi.spyOn(outfitLibraryApi, "uploadImage").mockResolvedValue(ok(receipt));
    const profile = structuredClone(examples.unclassified!.example.value);
    if (!isOutfitSchema("OutfitImageProfile", profile)) throw new Error("Invalid profile fixture");
    profile.assetId = receipt.asset.assetId;
    vi.spyOn(outfitLibraryApi, "image").mockResolvedValue({
      ok: true,
      data: profile,
      response: new Response(null, { status: 200, headers: { ETag: '"new-profile"' } }),
    });
    vi.spyOn(outfitLibraryApi, "plans").mockResolvedValue(ok({ items: [], nextCursor: null }));
    mount();
    fireEvent.click(await screen.findByRole("button", { name: "上传图片" }));
    fireEvent.change(screen.getByLabelText("选择图片文件"), {
      target: { files: [new File(["bytes"], "outfit.png", { type: "image/png" })] },
    });
    fireEvent.change(screen.getByLabelText("图片说明"), { target: { value: "测试穿搭图片" } });
    choose("图片来源", "licensed");
    fireEvent.change(screen.getByLabelText("来源说明"), { target: { value: "仅供上传流程测试" } });
    fireEvent.click(screen.getByRole("button", { name: "上传到图库" }));
    await screen.findByRole("heading", { name: "图片已入库" });
    fireEvent.click(screen.getByRole("button", { name: "继续整理分类" }));
    await waitFor(() => expect(outfitLibraryApi.image).toHaveBeenCalledWith(receipt.asset.assetId));
    await screen.findByRole("button", { name: "保存图片分类" });
  });
  it("keeps element, purpose, month, scene and review filters together across pages and returning from history", async () => {
    const read = vi
      .spyOn(outfitLibraryApi, "images")
      .mockResolvedValue(ok(page("金日图片", "next-page")));
    vi.spyOn(outfitLibraryApi, "uses").mockResolvedValue(ok({ items: [], nextCursor: null }));
    mount();
    await screen.findByRole("heading", { name: /金日图片/ });
    choose("适用日五行", "metal");
    choose("图片用途", "required_alternative");
    choose("月份", "9");
    choose("场景", "commute");
    choose("颜色", "black");
    choose("状态", "false");
    await screen.findByRole("heading", { name: /金日图片/ });
    const expected = {
      dayElement: "metal",
      imageSlot: "required_alternative",
      month: 9,
      scenario: "commute",
      colorCode: "black",
      eligible: false,
      limit: 20,
    };
    expect(read).toHaveBeenLastCalledWith({ ...expected, cursor: undefined });
    expect(screen.getByText(/已按封面用途核对全身构图与主辅配色/)).toBeInTheDocument();
    read.mockResolvedValueOnce(ok(page("下一页图片")));
    fireEvent.click(screen.getByRole("button", { name: "继续加载" }));
    await screen.findByRole("heading", { name: /下一页图片/ });
    expect(read).toHaveBeenLastCalledWith({ ...expected, cursor: "next-page" });
    fireEvent.click(screen.getAllByRole("button", { name: "使用记录" })[0]!);
    await screen.findByRole("heading", { name: "这张图片的使用记录" });
    fireEvent.click(screen.getByRole("button", { name: "← 返回图库" }));
    await screen.findByRole("heading", { name: /金日图片/ });
    expect(read).toHaveBeenLastCalledWith({ ...expected, cursor: undefined });
    expect(screen.getByRole("combobox", { name: "适用日五行" })).toHaveValue("metal");
    expect(screen.getByRole("combobox", { name: "图片用途" })).toHaveValue("required_alternative");
  });

  it("discards an old next page when the operator changes the day element during loading", async () => {
    const read = vi
      .spyOn(outfitLibraryApi, "images")
      .mockResolvedValue(ok(page("原筛选图片", "old-cursor")));
    mount();
    await screen.findByRole("heading", { name: /原筛选图片/ });
    let finish!: (value: Awaited<ReturnType<typeof outfitLibraryApi.images>>) => void;
    read.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          finish = resolve;
        }),
    );
    fireEvent.click(screen.getByRole("button", { name: "继续加载" }));
    expect(screen.getByRole("button", { name: "正在读取…" })).toBeDisabled();
    read.mockResolvedValue(ok(page("木日新图片")));
    choose("适用日五行", "wood");
    await screen.findByRole("heading", { name: /木日新图片/ });
    await act(async () => finish(ok(page("过期分页图片"))));
    expect(
      screen.queryByRole("heading", { name: /过期分页图片|原筛选图片/ }),
    ).not.toBeInTheDocument();
    expect(screen.getByText("已加载 1 条")).toBeInTheDocument();
    expect(read).toHaveBeenLastCalledWith({ dayElement: "wood", limit: 20, cursor: undefined });
  });

  it("keeps empty new results when an earlier first page arrives late", async () => {
    let finish!: (value: Awaited<ReturnType<typeof outfitLibraryApi.images>>) => void;
    const read = vi
      .spyOn(outfitLibraryApi, "images")
      .mockImplementationOnce(
        () =>
          new Promise((resolve) => {
            finish = resolve;
          }),
      )
      .mockResolvedValue(ok({ items: [], nextCursor: null }));
    mount();
    await screen.findByRole("combobox", { name: "适用日五行" });
    choose("适用日五行", "fire");
    await screen.findByRole("heading", { name: "还没有匹配的图片" });
    await act(async () => finish(ok(page("旧查询图片"))));
    expect(screen.queryByRole("heading", { name: /旧查询图片/ })).not.toBeInTheDocument();
    expect(read).toHaveBeenLastCalledWith({ dayElement: "fire", limit: 20, cursor: undefined });
  });

  it("keeps image-only filters out of template queries and restores them on return", async () => {
    vi.spyOn(outfitLibraryApi, "images").mockResolvedValue(ok(page("通勤图片")));
    const templates = vi
      .spyOn(outfitLibraryApi, "templates")
      .mockResolvedValue(ok({ items: [], nextCursor: null }));
    mount();
    await screen.findByRole("heading", { name: /通勤图片/ });
    choose("适用日五行", "water");
    choose("图片用途", "required_primary");
    choose("月份", "10");
    await screen.findByRole("heading", { name: /通勤图片/ });
    fireEvent.click(screen.getByRole("tab", { name: "搭配库" }));
    expect(routing.push).toHaveBeenLastCalledWith("/admin/library", { scroll: false });
    await waitFor(() =>
      expect(templates).toHaveBeenCalledWith({
        month: 10,
        scenario: undefined,
        limit: 20,
        cursor: undefined,
      }),
    );
    expect(screen.queryByRole("combobox", { name: "适用日五行" })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("tab", { name: "图库" }));
    expect(routing.push).toHaveBeenLastCalledWith("/admin/library?tab=images", { scroll: false });
    await screen.findByRole("heading", { name: /通勤图片/ });
    expect(screen.getByRole("combobox", { name: "适用日五行" })).toHaveValue("water");
    expect(screen.getByRole("combobox", { name: "图片用途" })).toHaveValue("required_primary");
  });

  it("ends the visible session when a catalogue read returns unauthorized", async () => {
    vi.spyOn(outfitLibraryApi, "images").mockResolvedValue({
      ok: false,
      error: {
        kind: "api-error",
        status: 401,
        requestId: null,
        retryAfterSeconds: null,
      },
    });
    mount();
    await screen.findByRole("heading", { name: "需要重新登录" });
    expect(screen.queryByRole("combobox", { name: "适用日五行" })).not.toBeInTheDocument();
  });
});
