import { fireEvent, render, screen, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import type { TodayPageData } from "../lib/today";
import { TodayPageContent } from "./today-page-content";
import { DailyExperienceView } from "./daily-experience-view";

const mockOpenPublicDate = vi.hoisted(() => vi.fn());
vi.mock("../lib/client-navigation", () => ({ openPublicDate: mockOpenPublicDate }));

const baseToday = {
  content: {
    calendar: {
      branch: "寅",
      dayElement: "wood",
      dayElementLabel: "木",
      ganzhiDay: "庚寅",
      lunarDateText: "六月初二",
      weekdayText: "星期三",
    },
    fortuneDate: "2026-07-15",
  },
  publicContentContext: {
    advancedFromCivilDate: false,
    servedFortuneDate: "2026-07-15",
    switchBoundary: "18:00",
  },
  requestContext: {
    civilDate: "2026-07-15",
    crossedDayBoundary: false,
    fortuneDate: "2026-07-15",
    shichen: "午",
  },
  imagePreviewSection: null,
  outfitPreviewSection: null,
} satisfies Omit<TodayPageData, "attentionSection" | "ciJiCard" | "daJiCard" | "pingCard">;

const daJiCard = {
  algorithmLabel: "大吉",
  colors: [{ colorCode: "red", name: "红色" }],
  contentVersion: "fd-20260715-r1",
  displayLabel: "今日优先",
  element: "fire",
  elementLabel: "火",
  explanation: "今日木日，木生火，火为大吉。",
  rank: 1,
  relationText: "木生火",
  tierCode: "da_ji",
} satisfies NonNullable<TodayPageData["daJiCard"]>;

const ciJiCard = {
  algorithmLabel: "次吉",
  colors: [{ colorCode: "lake_blue", name: "湖蓝" }],
  contentVersion: "fd-20260715-r1",
  displayLabel: "稳妥选择",
  element: "wood",
  elementLabel: "木",
  explanation: "与今日五行相同，作为稳妥选择。",
  rank: 2,
  relationText: "木与木同类",
  tierCode: "ci_ji",
} satisfies NonNullable<TodayPageData["ciJiCard"]>;

const pingCard = {
  algorithmLabel: "平",
  colors: [{ colorCode: "white", name: "白色" }],
  contentVersion: "fd-20260715-r1",
  displayLabel: "日常可穿",
  element: "metal",
  elementLabel: "金",
  explanation: "适合作为日常穿搭参考。",
  rank: 3,
  relationText: "金克木",
  tierCode: "ping",
} satisfies NonNullable<TodayPageData["pingCard"]>;

const attentionSection = {
  balanceSuggestion: {
    accessoryExamples: ["丝巾", "包"],
    description: "可以用当日大吉色的普通配饰做小面积补充，不需要整套换衣。",
    preferredTierCode: "da_ji",
    title: "已经穿了注意色",
  },
  contentVersion: "fd-20260715-r1",
  groups: [
    {
      algorithmLabel: "较差",
      colors: [{ colorCode: "black", name: "黑色" }],
      displayLabel: "注意",
      element: "water",
      elementLabel: "水",
      explanation: "今日建议降低大面积使用比例。",
      rank: 4,
      relationText: "水生木",
      tierCode: "jiao_cha",
    },
    {
      algorithmLabel: "不利",
      colors: [{ colorCode: "yellow", name: "黄色" }],
      displayLabel: "注意",
      element: "earth",
      elementLabel: "土",
      explanation: "今日建议减少使用。",
      rank: 5,
      relationText: "木克土",
      tierCode: "bu_li",
    },
  ],
} satisfies NonNullable<TodayPageData["attentionSection"]>;

const outfitPreviewSection = {
  cards: [
    {
      description: "同色系深浅变化属于穿搭参考。",
      formulaId: "formula-mono",
      href: "/outfits?fortuneDate=2026-07-15&expectedContentVersion=fd-20260715-r1&formulaId=formula-mono",
      kind: "mono",
      scenarioLabel: "日常",
      slots: [
        {
          colors: [{ colorCode: "red", name: "红色" }],
          garmentParts: ["上衣", "下装"],
          ratioPercent: 100,
          role: "primary",
          roleLabel: "主色",
          tierCode: "da_ji",
        },
      ],
      title: "红色同色系",
    },
    {
      description: "双色比例未确认时不编造百分比。",
      formulaId: "formula-dual",
      href: "/outfits?fortuneDate=2026-07-15&expectedContentVersion=fd-20260715-r1&formulaId=formula-dual",
      kind: "dual",
      scenarioLabel: "日常",
      slots: [
        {
          colors: [{ colorCode: "red", name: "红色" }],
          garmentParts: ["上衣"],
          ratioPercent: null,
          role: "primary",
          roleLabel: "主色",
          tierCode: "da_ji",
        },
        {
          colors: [{ colorCode: "lake_blue", name: "湖蓝" }],
          garmentParts: ["下装"],
          ratioPercent: null,
          role: "secondary",
          roleLabel: "辅助色",
          tierCode: "ci_ji",
        },
      ],
      title: "红色与湖蓝",
    },
    {
      description: "60/30/10 为穿搭参考，不是五行推算规则。",
      formulaId: "formula-triple",
      href: "/outfits?fortuneDate=2026-07-15&expectedContentVersion=fd-20260715-r1&formulaId=formula-triple",
      kind: "triple",
      scenarioLabel: "通勤",
      slots: [
        {
          colors: [{ colorCode: "red", name: "红色" }],
          garmentParts: ["上衣"],
          ratioPercent: 60,
          role: "primary",
          roleLabel: "主色",
          tierCode: "da_ji",
        },
        {
          colors: [{ colorCode: "lake_blue", name: "湖蓝" }],
          garmentParts: ["下装"],
          ratioPercent: 30,
          role: "secondary",
          roleLabel: "辅助色",
          tierCode: "ci_ji",
        },
        {
          colors: [{ colorCode: "white", name: "白色" }],
          garmentParts: ["鞋包", "配饰"],
          ratioPercent: 10,
          role: "accent",
          roleLabel: "点缀色",
          tierCode: "ping",
        },
      ],
      title: "三色通勤",
    },
  ],
  contentVersion: "fd-20260715-r1",
} satisfies NonNullable<TodayPageData["outfitPreviewSection"]>;

const imagePreviewSection = {
  cards: [
    {
      aiDisclosure: "AI 生成穿搭示意图",
      altText: "红色通勤穿搭",
      assetId: "asset-main",
      displayLabel: "主方案",
      formulaId: "formula-triple",
      height: 1600,
      items: [{ categoryLabel: "上衣", color: { colorCode: "red", name: "红色" } }],
      lookId: "look-main",
      mediaType: "image/webp",
      placement: "primary",
      scenarioLabel: "通勤",
      sortOrder: 1,
      title: "红色通勤主方案",
      url: "https://cdn.five.test/assets/fd-20260715-r1/main.webp",
      width: 1200,
    },
    {
      aiDisclosure: "AI 生成穿搭示意图",
      altText: "红色上衣和湖蓝下装的日常穿搭",
      assetId: "asset-alternate",
      displayLabel: "替代方案",
      formulaId: "formula-dual",
      height: 1600,
      items: [
        { categoryLabel: "上衣", color: { colorCode: "red", name: "红色" } },
        { categoryLabel: "下装", color: { colorCode: "lake_blue", name: "湖蓝" } },
      ],
      lookId: "look-alternate",
      mediaType: "image/webp",
      placement: "alternate",
      scenarioLabel: "日常",
      sortOrder: 2,
      title: "红色与湖蓝替代方案",
      url: "https://cdn.five.test/assets/fd-20260715-r1/alternate.webp",
      width: 1200,
    },
  ],
  contentVersion: "fd-20260715-r1",
} satisfies NonNullable<TodayPageData["imagePreviewSection"]>;

const basis = {
  contentVersion: "fd-20260715-r1",
  disclaimer: "内容基于传统文化规则整理，仅供穿搭参考。",
  steps: ["今日干支为庚寅", "日柱地支取寅", "寅属木，因此今日为木日"],
} satisfies NonNullable<TodayPageData["basis"]>;

const nextSteps = {
  basisHref: "/basis?fortuneDate=2026-07-15&expectedContentVersion=fd-20260715-r1",
  colorsHref: "/colors?fortuneDate=2026-07-15&expectedContentVersion=fd-20260715-r1",
  contentVersion: "fd-20260715-r1",
  outfitsHref:
    "/outfits?fortuneDate=2026-07-15&expectedContentVersion=fd-20260715-r1&formulaId=formula-mono",
  shareHref:
    "/share?fortuneDate=2026-07-15&expectedContentVersion=fd-20260715-r1&channelId=organic",
} satisfies NonNullable<TodayPageData["nextSteps"]>;

const share = {
  contentVersion: "fd-20260715-r1",
  copyText: "今日穿搭参考：优先火色，稳妥选择木色。",
  posterJobEndpoint: "/api/v1/poster-jobs",
  posterTemplateVersion: "poster-v1",
  summaryText: "今日木日，优先参考红、橙、紫、粉色系。",
} satisfies NonNullable<TodayPageData["share"]>;

const completeToday = {
  ...baseToday,
  attentionSection,
  basis,
  ciJiCard,
  daJiCard,
  imagePreviewSection,
  nextSteps,
  outfitPreviewSection,
  pingCard,
  share,
};

describe("TodayPageContent", () => {
  it("swipes the home content between civil today and tomorrow without changing on vertical scroll", () => {
    mockOpenPublicDate.mockClear();
    const { rerender } = render(<TodayPageContent today={completeToday} />);
    const swipe = (fromX: number, fromY: number, toX: number, toY: number) => {
      const content = document.querySelector(".fh-content")!;
      fireEvent.touchStart(content, { touches: [{ clientX: fromX, clientY: fromY }] });
      fireEvent.touchEnd(content, { changedTouches: [{ clientX: toX, clientY: toY }] });
    };
    swipe(280, 100, 100, 260);
    swipe(50, 100, 250, 105);
    expect(mockOpenPublicDate).not.toHaveBeenCalled();
    swipe(280, 100, 80, 105);
    expect(mockOpenPublicDate).toHaveBeenLastCalledWith("/daily/2026-07-16");
    expect(screen.queryByRole("navigation", { name: "切换日期" })).not.toBeInTheDocument();

    rerender(
      <TodayPageContent
        today={{
          ...completeToday,
          content: { ...completeToday.content, fortuneDate: "2026-07-16" },
        }}
      />,
    );
    mockOpenPublicDate.mockClear();
    swipe(280, 100, 80, 105);
    expect(mockOpenPublicDate).not.toHaveBeenCalled();
    swipe(50, 100, 250, 105);
    expect(mockOpenPublicDate).toHaveBeenLastCalledWith("/daily/2026-07-15");
    mockOpenPublicDate.mockClear();
    fireEvent.click(screen.getByRole("button", { name: "日历" }));
    swipe(280, 100, 80, 105);
    expect(mockOpenPublicDate).not.toHaveBeenCalled();
  });

  it("uses the accepted native structure and preserves admin field selection", () => {
    const select = vi.fn();
    render(
      <DailyExperienceView mode="admin-preview" today={completeToday} onSelectionChange={select} />,
    );
    fireEvent.click(screen.getByRole("heading", { name: "当日木日" }));
    expect(select).toHaveBeenLastCalledWith("calendar.summary");
    fireEvent.click(screen.getByText("今日木日，木生火，火为大吉。"));
    expect(select).toHaveBeenLastCalledWith("tier.da_ji.explanation");
    fireEvent.click(screen.getByRole("heading", { name: "红色通勤主方案" }));
    expect(select).toHaveBeenLastCalledWith("formula.formula-triple.title");
    fireEvent.click(screen.getByRole("button", { name: "选择分享文案" }));
    expect(select).toHaveBeenLastCalledWith("share.copy");
    expect(fireEvent.click(screen.getByRole("link", { name: "使用说明与反馈" }))).toBe(false);
    fireEvent.click(screen.getByRole("button", { name: "日历" }));
    expect(screen.getByText("预览仅展示当前编辑日期。")).toBeVisible();
    expect(screen.queryByRole("link", { name: /查看2026-/ })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "下个月" })).not.toBeInTheDocument();
    expect(select).toHaveBeenLastCalledWith("share.copy");
  });

  it("keeps the rank readonly and lets preview navigation work without selecting an editor", () => {
    const select = vi.fn();
    render(
      <DailyExperienceView mode="admin-preview" today={completeToday} onSelectionChange={select} />,
    );
    fireEvent.click(screen.getByRole("heading", { name: "大吉" }));
    expect(select).toHaveBeenLastCalledWith("tier.da_ji.explanation");
    fireEvent.click(screen.getByLabelText("第 1 档"));
    expect(select).toHaveBeenLastCalledWith("tier.da_ji.algorithm");
    select.mockClear();
    fireEvent.click(screen.getByRole("button", { name: "大吉搭配建议" }));
    expect(screen.getByRole("button", { name: "大吉搭配建议" })).toHaveAttribute(
      "aria-expanded",
      "true",
    );
    expect(select).not.toHaveBeenCalled();
  });

  it("shows the date, five tiers, basis and actual outfits in native reading order", () => {
    render(<TodayPageContent today={completeToday} />);
    const main = screen.getByRole("main");
    const labels = ["大吉", "次吉", "平", "较差", "不利"];
    const sections = labels.map((name) => screen.getByRole("region", { name }));
    expect(
      sections.every(
        (section) => section.getAttribute("data-content-version") === "fd-20260715-r1",
      ),
    ).toBe(true);
    const text = main.textContent ?? "";
    expect(text.indexOf("穿衣配色")).toBeLessThan(text.indexOf("推算依据"));
    expect(text.indexOf("推算依据")).toBeLessThan(text.indexOf("当日穿搭示范"));
    expect(screen.getByText("2套参考")).toBeVisible();
    expect(screen.getByRole("img", { name: "人物与青绿山水" })).toBeVisible();
  });

  it("keeps all Chinese color names and limits outfit actions to the three positive tiers", () => {
    render(<TodayPageContent today={completeToday} />);
    expect(within(screen.getByRole("region", { name: "大吉" })).getByText("火行色")).toBeVisible();
    expect(within(screen.getByRole("region", { name: "平" })).getByText("白色")).toBeVisible();
    expect(screen.getAllByRole("button", { name: /档穿法/u })).toHaveLength(3);
    expect(
      within(screen.getByRole("region", { name: "较差" })).queryByRole("button", {
        name: /看穿法/u,
      }),
    ).not.toBeInTheDocument();
  });

  it("exposes three image choices and supports keyboard selection of the third outfit", () => {
    const third = {
      ...imagePreviewSection.cards[0]!,
      lookId: "look-third",
      assetId: "asset-third",
      formulaId: "formula-mono",
      placement: "supplemental" as const,
      sortOrder: 3 as const,
      title: "红色休闲第三套",
      url: "https://cdn.five.test/third.webp",
    };
    render(
      <TodayPageContent
        today={{
          ...completeToday,
          imagePreviewSection: {
            ...imagePreviewSection,
            cards: [...imagePreviewSection.cards, third],
          },
        }}
      />,
    );
    const tabs = screen.getAllByRole("tab");
    expect(tabs).toHaveLength(3);
    expect(tabs.map((tab) => tab.querySelector("img")?.getAttribute("src"))).toEqual(
      [...imagePreviewSection.cards, third].map((card) => card.url),
    );
    fireEvent.keyDown(tabs[0]!, { key: "End" });
    expect(tabs[2]).toHaveFocus();
    expect(tabs[2]).toHaveAttribute("aria-selected", "true");
    expect(screen.getByRole("article", { name: third.title })).toHaveAttribute(
      "data-look-id",
      third.lookId,
    );
    fireEvent.keyDown(tabs[2]!, { key: "ArrowRight" });
    expect(tabs[0]).toHaveFocus();
    expect(tabs[0]).toHaveAttribute("aria-selected", "true");
  });

  it("switches the selected outfit and opens its local detail inside admin preview", () => {
    render(<DailyExperienceView mode="admin-preview" today={completeToday} />);
    fireEvent.click(screen.getByRole("tab", { name: "红色与湖蓝替代方案" }));
    expect(screen.getByRole("tab", { name: "红色与湖蓝替代方案" })).toHaveAttribute(
      "aria-selected",
      "true",
    );
    fireEvent.click(screen.getByRole("button", { name: "查看穿搭详情" }));
    expect(screen.getByRole("heading", { name: "穿搭详情" })).toBeVisible();
    expect(screen.getByRole("region", { name: "颜色比例与位置" })).toHaveTextContent("湖蓝");
    expect(screen.getByRole("article", { name: "红色与湖蓝替代方案" })).toHaveAttribute(
      "data-content-version",
      "fd-20260715-r1",
    );
    fireEvent.click(screen.getByRole("button", { name: /返回配色/u }));
    expect(screen.getByRole("tab", { name: "红色与湖蓝替代方案" })).toHaveAttribute(
      "aria-selected",
      "true",
    );
  });

  it("preserves the entry channel and version through real help, share and detail links", () => {
    render(<TodayPageContent channelId="wechat_official" today={completeToday} />);
    const help = screen.getByRole("link", { name: "使用说明与反馈" });
    expect(help).toHaveAttribute(
      "href",
      "/help?fortuneDate=2026-07-15&expectedContentVersion=fd-20260715-r1&channelId=wechat_official",
    );
    const detail = screen.getByRole("link", { name: "查看红色通勤主方案穿搭详情" });
    const url = new URL(detail.getAttribute("href")!, "https://five.test");
    expect(url.searchParams.get("channelId")).toBe("wechat_official");
    expect(url.searchParams.get("expectedContentVersion")).toBe("fd-20260715-r1");
    expect(url.searchParams.get("lookId")).toBe("look-main");
    expect(url.searchParams.get("view")).toBe("plan");
    expect(screen.getByRole("link", { name: "分享与海报" })).toHaveAttribute(
      "href",
      expect.stringContaining("channelId=wechat_official"),
    );
    expect(screen.getByText(basis.disclaimer)).toBeVisible();
    expect(screen.queryByText("微信登录")).not.toBeInTheDocument();
  });
});
