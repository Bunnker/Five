import { describe, expect, it } from "vitest";
import { dailyContentFixture } from "../../../web/src/test-fixtures/daily-content";
import { isReviewedColorCode, reviewedColorPalette } from "../../../web/src/lib/color-palette";
import type { Color, ContentView, LookView } from "./content";
import { projectLookDetail } from "./look-detail";

function color(code: string): Color {
  if (!isReviewedColorCode(code)) throw new Error("未知测试色名");
  return { colorCode: code, ...reviewedColorPalette[code] };
}

function example(kind: "mono" | "dual" | "triple") {
  const content = dailyContentFixture();
  const raw = content.outfitFormulas.find((formula) => formula.kind === kind);
  if (!raw) throw new Error("缺少测试方案");
  const formula: ContentView["formulas"][number] = {
    ...raw,
    slots: raw.slots.map((slot) => ({
      ...slot,
      colorNames: slot.colorCodes.map((code) => color(code).name).join("、"),
    })),
  };
  const source =
    content.looks.find((look) => look.formulaId === formula.formulaId) ?? content.looks[0];
  const look: LookView = {
    ...source,
    formulaId: formula.formulaId,
    imageUrl: source.coverImage.url,
    colors: [...new Set(source.items.map((item) => item.colorCode))].map(color),
  };
  return { look, formula };
}

describe("原生穿搭详情投影", () => {
  it("同色槽展示红橙两色，不把100%展示为穿衣要求，也不重复基础单品", () => {
    const { look, formula } = example("mono");
    formula.slots[0].colorCodes = ["red", "orange"];
    formula.slots[0].colorNames = "红色、橙色";
    formula.slots[0].garmentParts = ["上衣", "下装"];
    const detail = projectLookDetail(look, formula);
    expect(detail).toMatchObject({ mono: true, ratioLabel: "同色系搭配", showRatioBar: false });
    expect(detail?.colors.map((item) => item.name)).toEqual(["红色", "橙色"]);
    expect(detail?.slots[0]).toMatchObject({
      partLabel: "上衣、下装",
      ratioLabel: "",
      ratioPercent: 0,
      descriptions: [],
    });
    expect(detail?.otherItems).toEqual([]);
    expect(detail?.summaryItems).toEqual(["红色上衣"]);
  });

  it("双色比例未提供时不造百分比，仍完整呈现具体颜色", () => {
    const { look, formula } = example("dual");
    const detail = projectLookDetail(look, formula);
    expect(detail?.showRatioBar).toBe(false);
    expect(detail?.slots.map((slot) => slot.ratioLabel)).toEqual(["", ""]);
    expect(detail?.colors.map((item) => item.name)).toEqual(["红色", "绿色"]);
  });

  it("省略重复的主色部位标签，保留真正的材质和颜色细节", () => {
    const { look, formula } = example("mono");
    formula.slots[0].colorCodes = ["red", "orange"];
    formula.slots[0].garmentParts = ["上衣", "下装"];
    look.items[0].description = "主色：上衣、下装";
    const detail = projectLookDetail(look, formula);
    expect(detail?.slots[0]).toMatchObject({
      partLabel: "上衣、下装",
      descriptions: [],
    });
    expect(detail?.otherItems).toEqual([]);
    look.items[0].description = "主色：上衣、下装，红色棉麻西装搭配橙色长裙";
    expect(projectLookDetail(look, formula)?.slots[0].descriptions).toEqual([
      "主色：上衣、下装，红色棉麻西装搭配橙色长裙",
    ]);
  });

  it("三色比例来自对应方案槽，并保留浅色可见边框", () => {
    const { look, formula } = example("triple");
    const detail = projectLookDetail(look, formula);
    expect(detail?.showRatioBar).toBe(true);
    expect(detail?.slots.map((slot) => slot.ratioPercent)).toEqual([60, 30, 10]);
    expect(detail?.slots.map((slot) => slot.ratioLabel)).toEqual(["约60%", "约30%", "约10%"]);
    expect(detail?.slots[2].colors[0]).toMatchObject({ name: "白色", isLight: true });
  });

  it("保留有区别的单品细节与替换建议，拒绝混入其他方案比例", () => {
    const { look, formula } = example("mono");
    look.items[0].description = "红色短袖上衣，衣摆自然垂落";
    look.alternatives = [{ replaceCategory: "top", description: "可换成已有的红色上衣。" }];
    const detail = projectLookDetail(look, formula);
    expect(detail?.slots[0].descriptions).toEqual(["红色短袖上衣，衣摆自然垂落"]);
    expect(detail?.otherItems).toEqual([]);
    expect(detail?.alternatives).toEqual(["可换成已有的红色上衣。"]);
    const wrong = projectLookDetail(look, example("triple").formula);
    expect(wrong?.slots).toEqual([]);
    expect(wrong?.showRatioBar).toBe(false);
    expect(wrong?.otherItems).toEqual(["红色短袖上衣，衣摆自然垂落"]);
  });

  it("不归一化缺失或不完整的原始比例", () => {
    const { look, formula } = example("dual");
    formula.slots[0].ratioPercent = 60;
    formula.slots[1].ratioPercent = 20;
    expect(projectLookDetail(look, formula)?.showRatioBar).toBe(false);
    expect(projectLookDetail(null, formula)).toBeNull();
  });
});
