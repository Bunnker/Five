import { describe, expect, it } from "vitest";
import { getDesignPreviewView } from "../development/design-preview";
import { formatGanzhiLine } from "./calendar-display";
import { homeContent } from "./home-model";

function preview(date: string) {
  const view = getDesignPreviewView(date);
  if (!view) throw new Error("测试日期没有可读夹具");
  return view;
}

describe("完整年月日干支展示", () => {
  it("设计演示数据已补齐与所选日期对应的完整年月日", () => {
    expect(homeContent(preview("2026-08-09")).heroGanzhiLine).toBe("丙午年 丙申月 乙卯日");
    expect(homeContent(preview("2026-08-10")).heroGanzhiLine).toBe("丙午年 丙申月 丙辰日");
  });

  it("展示提供的年、月、日，不解释或计算日历", () => {
    expect(formatGanzhiLine({ ganzhiYear: "丙午", ganzhiMonth: "丁酉", ganzhiDay: "丁亥" })).toBe(
      "丙午年 丁酉月 丁亥日",
    );
  });

  it("兼容日干支已经带日后缀，年和月已有后缀也不重复", () => {
    expect(
      formatGanzhiLine({ ganzhiYear: "丙午年", ganzhiMonth: "丁酉月", ganzhiDay: "丁亥日" }),
    ).toBe("丙午年 丁酉月 丁亥日");
  });

  it("旧响应缺年或月时只显示已有日，不凭空补月份", () => {
    expect(formatGanzhiLine({ ganzhiDay: "丁亥日" })).toBe("丁亥日");
    expect(formatGanzhiLine({ ganzhiYear: "丙午", ganzhiDay: "丁亥" })).toBe("丁亥日");
    expect(formatGanzhiLine({ ganzhiMonth: "丁酉", ganzhiDay: "丁亥" })).toBe("丁亥日");
    expect(formatGanzhiLine(null)).toBe("");
  });

  it("首页切换日内容时全行随同一份calendar替换，清空内容不留前一天文字", () => {
    const first = preview("2026-08-09");
    const next = preview("2026-08-10");
    const firstView = {
      ...first,
      calendar: { ...first.calendar, ganzhiYear: "丙午", ganzhiMonth: "丙申" },
    };
    const nextView = {
      ...next,
      calendar: { ...next.calendar, ganzhiYear: "丙午", ganzhiMonth: "丙申" },
    };
    expect(homeContent(firstView).heroGanzhiLine).toBe("丙午年 丙申月 乙卯日");
    expect(homeContent(nextView).heroGanzhiLine).toBe("丙午年 丙申月 丙辰日");
    expect(homeContent(null).heroGanzhiLine).toBe("");
  });
});
