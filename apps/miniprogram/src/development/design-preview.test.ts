import { describe, expect, it } from "vitest";
import { DesignPreview, getDesignPreviewView } from "./design-preview";

describe("设计预览夹具边界", () => {
  it("日期摘要公开全部已知五行，已有样例可直接查看，准备中仍不可读", () => {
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
    expect(preview.access()).toBe("free");
    expect(preview.view()?.date).toBe("2026-08-11");
    preview.select("2026-08-14");
    expect(preview.dates().find((day) => day.date === preview.selected)?.element).toBe("金");
    expect(preview.access()).toBe("preparing");
    expect(preview.view()).toBeNull();
  });
  it("只提供锚点已准备三套图，未来不伪造穿搭，准备中与未知日期无内容", () => {
    const anchor = getDesignPreviewView("2026-08-09");
    expect(anchor?.looks).toHaveLength(3);
    expect(anchor?.publicDaily).toMatchObject({
      numbers: { values: [26, 40, 43] },
      zodiacs: {
        items: [
          { name: "狗", iconPath: "/assets/zodiac/dog.png" },
          { name: "猪", iconPath: "/assets/zodiac/pig.png" },
          { name: "羊", iconPath: "/assets/zodiac/goat.png" },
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
  it("运势静态夹具随所选日期变化，十二生肖完整且与推荐生肖一致", () => {
    const today = getDesignPreviewView("2026-08-09")!.publicDaily!;
    const tomorrow = getDesignPreviewView("2026-08-10")!.publicDaily!;
    expect(today.fortune.title).toBe("生发有序");
    expect(tomorrow.fortune.title).toBe("稳中有进");
    expect(tomorrow.numbers.values).not.toEqual(today.numbers.values);
    expect(today.zodiacReadings?.items).toHaveLength(12);
    expect(new Set(today.zodiacReadings?.items.map((item) => item.anchorId)).size).toBe(12);
    expect(
      today.zodiacReadings?.items.filter((item) => item.recommended).map((item) => item.name),
    ).toEqual(["羊", "狗", "猪"]);
    expect(tomorrow.zodiacReadings?.items).not.toEqual(today.zodiacReadings?.items);
    expect(today.fortune.disclaimer).toContain("设计预览");
  });
  it("方位与宜忌静态样例随所选日期切换，保留完整原始术语", () => {
    const today = getDesignPreviewView("2026-08-09")!.publicDaily!.almanac!;
    const tomorrow = getDesignPreviewView("2026-08-10")!.publicDaily!.almanac!;
    expect(today).toMatchObject({
      xiDirection: "西北",
      caiDirection: "东北",
      yiText: "祭祀、入殓、移柩、结网、启钻、安葬、除服、成服、馀事勿取",
      ji: ["诸事不宜"],
      jiText: "诸事不宜",
    });
    expect(tomorrow).toMatchObject({ xiDirection: "西南", caiDirection: "西南" });
    expect(tomorrow.yi).toHaveLength(17);
    expect(tomorrow.yiText).toBe(tomorrow.yi.join("、"));
    expect(tomorrow.jiText).not.toEqual(today.jiText);
  });
  it("已准备样例无需解锁，越界步进停在端点，未知日期不回落到首日", () => {
    const preview = new DesignPreview();
    expect(preview.access("2026-08-10")).toBe("free");
    expect(preview.access("2026-08-16")).toBe("free");
    expect(preview.access("2026-08-14")).toBe("preparing");
    preview.step(-1);
    expect(preview.selected).toBe("2026-08-09");
    preview.select("2026-08-16");
    preview.step(1);
    expect(preview.selected).toBe("2026-08-16");
    expect(preview.select("2030-01-01")).toBe(true);
    expect(preview.access()).toBe("unavailable");
    expect(preview.view()).toBeNull();
    preview.step(1);
    expect(preview.selected).toBe("2030-01-01");
    expect(preview.select("2030-02-30")).toBe(false);
  });
});
