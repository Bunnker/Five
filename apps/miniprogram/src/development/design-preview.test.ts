import { describe, expect, it } from "vitest";
import { DesignPreview, getDesignPreviewView } from "./design-preview";

describe("设计预览夹具边界", () => {
  it("日期摘要公开全部已知五行，正文仍按权益与准备状态隔离", () => {
    const preview = new DesignPreview();
    expect(preview.dates().map((day) => day.element)).toEqual([
      "木",
      "土",
      "火",
      "火",
      "土",
      "金",
      "金",
      "土",
    ]);
    preview.select("2026-08-11");
    expect(preview.access()).toBe("locked");
    expect(preview.view()).toBeNull();
    preview.member = true;
    preview.select("2026-08-14");
    expect(preview.dates().find((day) => day.date === preview.selected)?.element).toBe("金");
    expect(preview.access()).toBe("preparing");
    expect(preview.view()).toBeNull();
  });
  it("只提供锚点已准备三套图，未来不伪造穿搭，准备中与未知日期无内容", () => {
    const anchor = getDesignPreviewView("2026-08-09");
    expect(anchor?.looks).toHaveLength(3);
    expect(anchor?.publicDaily).toMatchObject({
      numbers: { values: [5, 36, 46] },
      zodiacs: {
        items: [
          { name: "兔", iconPath: "/assets/zodiac/rabbit.png" },
          { name: "虎", iconPath: "/assets/zodiac/tiger.png" },
          { name: "马", iconPath: "/assets/zodiac/horse.png" },
        ],
      },
    });
    expect(anchor?.looks.every((look) => look.imageUrl.startsWith("/assets/design-preview/"))).toBe(
      true,
    );
    expect(getDesignPreviewView("2026-08-10")?.looks).toEqual([]);
    expect(getDesignPreviewView("2026-08-14")).toBeNull();
    expect(getDesignPreviewView("2030-01-01")).toBeNull();
    expect(getDesignPreviewView("2026-08-09", "missing")).toBeNull();
    expect(getDesignPreviewView("2026-08-10", "demo-look-mono")).toBeNull();
  });
  it("免费优先于会员状态，准备中始终不可读，越界步进停在端点", () => {
    const preview = new DesignPreview();
    preview.member = true;
    preview.afternoon = true;
    expect(preview.access("2026-08-10")).toBe("free");
    expect(preview.access("2026-08-14")).toBe("preparing");
    preview.step(-1);
    expect(preview.selected).toBe("2026-08-09");
    preview.select("2026-08-16");
    preview.step(1);
    expect(preview.selected).toBe("2026-08-16");
  });
});
