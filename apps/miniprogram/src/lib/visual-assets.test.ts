import { describe, expect, it } from "vitest";
import { reviewedColorPalette } from "../../../web/src/lib/color-palette";
import { accessoryItems, elementStyle, silkSwatch } from "./visual-assets";

describe("小程序配色素材投影", () => {
  it("按稳定色码选择格子并保留接口色名与值，不因排序或别名改变错色", () => {
    const color = { colorCode: "ivory", name: "乳白色", value: "#f5edd7", isLight: true };
    const view = silkSwatch(color, "金");
    expect(view).toMatchObject({ ...color, available: true, src: "/assets/silk-color-atlas.png" });
    expect(view.imageStyle).toContain("left:-110.165975%");
    expect(view.imageStyle).toContain("top:-213.71308%");
    expect(view.frameStyle).toBe("height:0;padding-top:98.340249%;");
  });

  it("跨元素、未知颜色或未知五行退回原色，不借用其他格", () => {
    const red = { colorCode: "red", ...reviewedColorPalette.red };
    expect(silkSwatch(red, "水")).toMatchObject({ ...red, available: false, src: "" });
    expect(silkSwatch(red, "未知").available).toBe(false);
    expect(silkSwatch({ ...red, colorCode: "unknown", name: "新颜色" }, "火").available).toBe(
      false,
    );
    expect(silkSwatch({ ...red, colorCode: "legacy" }, "火").available).toBe(true);
  });

  it("24色每色只匹配一组，保留全部浅色标识", () => {
    const elements = ["火", "木", "金", "水", "土"];
    const counts = elements.map(
      (element) =>
        Object.entries(reviewedColorPalette).filter(
          ([colorCode, color]) => silkSwatch({ colorCode, ...color }, element).available,
        ).length,
    );
    expect(counts).toEqual([4, 5, 5, 5, 5]);
    for (const [colorCode, color] of Object.entries(reviewedColorPalette)) {
      const matches = elements
        .map((element) => silkSwatch({ colorCode, ...color }, element))
        .filter((view) => view.available);
      expect(matches).toHaveLength(1);
      expect(matches[0]).toMatchObject({ colorCode, ...color });
    }
  });

  it("配饰按推荐元素取整行，单品和中文色名对应，未知元素不展示", () => {
    expect(accessoryItems("金").map((item) => [item.name, item.colorName])).toEqual([
      ["丝巾", "乳白"],
      ["包", "乳白"],
      ["耳饰", "金色"],
    ]);
    expect(accessoryItems("水").map((item) => item.colorName)).toEqual(["藏青", "藏青", "宝蓝"]);
    expect(accessoryItems("金")[2]?.imageStyle).toContain("left:-200%;top:-200%;");
    expect(accessoryItems("?")).toEqual([]);
    expect(new Set(["火", "木", "金", "水", "土"].map(elementStyle)).size).toBe(5);
  });
});
