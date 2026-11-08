import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { isOutfitSchema } from "@five/api-contract/outfit-library";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ManualImagePromptButton } from "./manual-image-prompt-dialog";
import {
  buildManualImagePrompt,
  initialPromptSettings,
  templatePromptRoles,
  type PromptSource,
} from "./manual-image-prompt";

const examples = JSON.parse(
  readFileSync(resolve(process.cwd(), "../../docs/api/examples/outfit-library.json"), "utf8"),
) as Record<string, { example: { value: unknown } }>;
function source(kind: "template" | "plan"): PromptSource {
  const value = structuredClone(examples[kind]!.example.value);
  if (kind === "template" && isOutfitSchema("OutfitTemplate", value))
    return { kind, definition: value.workingDefinition, label: "模板工作稿" };
  if (kind === "plan" && isOutfitSchema("OutfitPlan", value))
    return { kind, definition: value.definition, label: "已保存配色方案" };
  throw new Error("Invalid fixture");
}
function mount(input: PromptSource) {
  render(<ManualImagePromptButton source={input} />);
  fireEvent.click(screen.getByRole("button", { name: "生图提示词" }));
  return screen.getByRole("textbox", { name: "完整生图提示词" }) as HTMLTextAreaElement;
}
const dialogMethods = ["showModal", "close"] as const;
const originalDialogMethods = dialogMethods.map((name) =>
  Object.getOwnPropertyDescriptor(HTMLDialogElement.prototype, name),
);
beforeEach(() => {
  // jsdom lacks the native dialog lifecycle; real focus trapping is checked in the browser.
  Object.defineProperty(HTMLDialogElement.prototype, "showModal", {
    configurable: true,
    value: function (this: HTMLDialogElement) {
      this.open = true;
    },
  });
  Object.defineProperty(HTMLDialogElement.prototype, "close", {
    configurable: true,
    value: function (this: HTMLDialogElement) {
      this.open = false;
      this.dispatchEvent(new Event("close"));
    },
  });
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  dialogMethods.forEach((name, index) => {
    const descriptor = originalDialogMethods[index];
    if (descriptor) Object.defineProperty(HTMLDialogElement.prototype, name, descriptor);
    else Reflect.deleteProperty(HTMLDialogElement.prototype, name);
  });
});

describe("manual outfit image prompts", () => {
  it("requires all template roles including shoes before preparing a usable prompt", () => {
    const input = source("template");
    const settings = initialPromptSettings();
    expect(buildManualImagePrompt(input, settings).missingColors.length).toBeGreaterThan(0);
    for (const role of templatePromptRoles(input)) settings.colors[role] = "ivory";
    const result = buildManualImagePrompt(input, settings);
    expect(result.missingColors).toEqual([]);
    for (const part of input.definition.parts) {
      for (const field of [
        part.itemName,
        part.silhouette,
        part.material,
        part.length,
        part.wearingMethod,
      ])
        expect(result.text).toContain(field);
    }
    expect(result.text).toContain("近似参考色 #f5edd7");
    expect(result.text).toContain("头顶、完整发型、双手、衣摆、双脚和鞋底");
    expect(result.text).not.toContain("【待选择");
  });

  it("keeps each plan color on its original garment, including multiple colors", () => {
    const input = source("plan");
    if (input.kind !== "plan") throw new Error("Expected plan");
    input.definition.parts[0]!.colors = [
      { colorCode: "white", role: "primary" },
      { colorCode: "ivory", role: "accent" },
    ];
    const settings = { ...initialPromptSettings(), colors: { primary: "red" } };
    const result = buildManualImagePrompt(input, settings);
    expect(result.missingColors).toEqual([]);
    const firstGarment = result.text.split("2. ")[0]!;
    expect(firstGarment).toContain("白色（主色");
    expect(firstGarment).toContain("乳白（点缀色");
    expect(firstGarment).not.toContain("红色（主色");
    input.definition.parts[0]!.colors[0]!.colorCode = "unknown-color";
    expect(buildManualImagePrompt(input, settings).missingColors).toContain(
      `${input.definition.parts[0]!.itemName}的主色`,
    );
  });

  it("only asks to preserve a reference model when the operator will attach one", () => {
    const input = source("plan");
    expect(buildManualImagePrompt(input, initialPromptSettings()).text).not.toContain(
      "【参考图人物一致性】",
    );
    const result = buildManualImagePrompt(input, {
      ...initialPromptSettings(),
      useReference: true,
      extra: "人物略靠左，右侧留白",
      pose: "angle",
      background: "street",
    });
    expect(result.text).toContain("若未收到参考图，请先提醒我补充参考图");
    expect(result.text).toContain("人物略靠左，右侧留白");
    expect(result.text).toContain("轻微侧转约20度");
    expect(result.text).toContain("现代建筑步道");
  });

  it("offers explicit age and beauty profiles instead of relying on a vague beautiful label", () => {
    const input = source("plan");
    const result = buildManualImagePrompt(input, {
      ...initialPromptSettings(),
      beautyProfile: "mature_elegant",
    });
    expect(result.text).toContain("38—48岁的成年模特");
    expect(result.text).toContain("保留真实皮肤纹理和自然年龄感");
    expect(result.text).not.toContain("网红磨皮");
  });

  it("blocks copying incomplete colors, then copies the fully populated current text", async () => {
    const input = source("template");
    const clipboard = vi.fn().mockResolvedValue(undefined);
    vi.stubGlobal("navigator", { clipboard: { writeText: clipboard } });
    const text = mount(input);
    expect(screen.getByRole("button", { name: "复制完整提示词" })).toBeDisabled();
    for (const combobox of screen
      .getAllByRole("combobox")
      .slice(0, templatePromptRoles(input).length))
      fireEvent.change(combobox, { target: { value: "ivory" } });
    fireEvent.click(screen.getByRole("button", { name: "复制完整提示词" }));
    await screen.findByText("已复制，可粘贴到AI生图窗口。");
    expect(clipboard).toHaveBeenCalledWith(text.value);
    expect(text.value).not.toContain("【待选择");
  });

  it("retains custom text when closing and reopening, and confirms before resetting it", async () => {
    const text = mount(source("plan"));
    fireEvent.click(screen.getByRole("button", { name: "编辑全文" }));
    fireEvent.change(text, { target: { value: "自定义完整穿搭要求" } });
    fireEvent.click(screen.getByRole("button", { name: "关闭生图提示词窗口" }));
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "生图提示词" })).toHaveFocus();
    fireEvent.click(screen.getByRole("button", { name: "生图提示词" }));
    expect(text).toHaveValue("自定义完整穿搭要求");
    fireEvent.click(screen.getByRole("button", { name: "回到标准稿" }));
    fireEvent.click(screen.getByRole("button", { name: "保留手改" }));
    expect(text).toHaveValue("自定义完整穿搭要求");
    fireEvent.change(text, { target: { value: "" } });
    expect(screen.getByRole("button", { name: "复制完整提示词" })).toBeDisabled();
    fireEvent.click(screen.getByRole("button", { name: "回到标准稿" }));
    fireEvent.click(screen.getByRole("button", { name: "确认回到标准稿" }));
    await waitFor(() => expect(text.value).toContain("【固定服装清单"));
    expect(text).toHaveAttribute("readonly");
  });

  it("selects the exact edited text when clipboard permission is unavailable", async () => {
    vi.stubGlobal("navigator", {
      clipboard: { writeText: vi.fn().mockRejectedValue(new Error("Denied")) },
    });
    const text = mount(source("plan"));
    fireEvent.click(screen.getByRole("button", { name: "编辑全文" }));
    fireEvent.change(text, { target: { value: "仅本次编辑全文" } });
    fireEvent.click(screen.getByRole("button", { name: "复制完整提示词" }));
    await screen.findByText(/自动复制未成功/u);
    expect(text.selectionStart).toBe(0);
    expect(text.selectionEnd).toBe(text.value.length);
    expect(text).toHaveFocus();
  });

  it("downloads the edited prompt as text with the outfit name", async () => {
    const input = source("plan");
    let exported: Blob | undefined;
    vi.stubGlobal(
      "URL",
      class extends URL {
        static createObjectURL(blob: Blob) {
          exported = blob;
          return "blob:manual-prompt-test";
        }
        static revokeObjectURL() {}
      },
    );
    let filename = "";
    vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(function (
      this: HTMLAnchorElement,
    ) {
      filename = this.download;
    });
    const text = mount(input);
    fireEvent.click(screen.getByRole("button", { name: "编辑全文" }));
    fireEvent.change(text, { target: { value: "这是一套手工校正的完整穿搭要求" } });
    fireEvent.click(screen.getByRole("button", { name: "下载文本" }));
    expect(filename).toBe(`${input.definition.name}-生图提示词.txt`);
    expect(exported?.type).toBe("text/plain;charset=utf-8");
    const content = await new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(reader.result);
      reader.onerror = reject;
      reader.readAsText(exported!);
    });
    expect(content).toBe(text.value);
  });

  it("keeps keyboard navigation within the open prompt window", () => {
    vi.spyOn(HTMLElement.prototype, "getClientRects").mockImplementation(() =>
      Object.assign([new DOMRect()], { item: () => new DOMRect() }),
    );
    mount(source("plan"));
    const first = screen.getByRole("button", { name: "关闭生图提示词窗口" });
    const last = screen.getByRole("button", { name: "复制完整提示词" });
    first.focus();
    fireEvent.keyDown(first, { key: "Tab", shiftKey: true });
    expect(last).toHaveFocus();
    fireEvent.keyDown(last, { key: "Tab" });
    expect(first).toHaveFocus();
  });
});
