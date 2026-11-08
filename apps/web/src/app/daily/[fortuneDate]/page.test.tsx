import { fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { dailyContentFixture } from "../../../test-fixtures/daily-content";
import { parsePublicDailyContent } from "../../../lib/today";
import type { DailyLandingData } from "../../../lib/daily";
import DailyPage from "./page";

const { analyticsReporterMock, headersMock, loadDailyResultMock } = vi.hoisted(() => ({
  analyticsReporterMock: vi.fn(),
  headersMock: vi.fn(),
  loadDailyResultMock: vi.fn(),
}));

vi.mock("next/headers", () => ({
  headers: headersMock,
}));

vi.mock("../../../lib/daily", () => ({
  loadDailyResult: loadDailyResultMock,
}));

vi.mock("./daily-analytics-reporter", () => ({
  DailyAnalyticsReporter: (props: unknown) => {
    analyticsReporterMock(props);
    return null;
  },
}));

const contentVersion = "fd-20260715-r4";
const parsed = parsePublicDailyContent(
  dailyContentFixture("2026-07-15", contentVersion),
  contentVersion,
);
if (!parsed) throw new Error("Invalid daily test fixture");
const daily: DailyLandingData = { ...parsed, versionChanged: true };

describe("DailyPage", () => {
  it("reads the QR-requested men's channel and keeps its share and poster entrance", async () => {
    loadDailyResultMock.mockResolvedValue({ daily: { ...daily, audience: "men" }, kind: "ready" });
    render(
      await DailyPage({
        params: Promise.resolve({ fortuneDate: "2026-07-15" }),
        searchParams: Promise.resolve({ expectedContentVersion: contentVersion, audience: "men" }),
      }),
    );
    expect(loadDailyResultMock).toHaveBeenCalledWith(
      expect.objectContaining({ fortuneDate: "2026-07-15", audience: "men" }),
    );
    expect(screen.getByRole("link", { name: "分享与海报" })).toHaveAttribute(
      "href",
      expect.stringContaining("audience=men"),
    );
  });
  beforeEach(() => {
    headersMock.mockReset();
    loadDailyResultMock.mockReset();
    analyticsReporterMock.mockReset();
    headersMock.mockResolvedValue(new Headers({ "x-request-id": "request-daily-page" }));
    loadDailyResultMock.mockResolvedValue({ daily, kind: "ready" });
  });

  it("renders the specified date and its current safe public version", async () => {
    render(
      await DailyPage({
        params: Promise.resolve({ fortuneDate: "2026-07-15" }),
        searchParams: Promise.resolve({
          channelId: "user_share",
          expectedContentVersion: "fd-20260715-r3",
          referralId: "referral:aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
        }),
      }),
    );

    expect(loadDailyResultMock).toHaveBeenCalledWith({
      expectedContentVersion: "fd-20260715-r3",
      fortuneDate: "2026-07-15",
      requestId: "request-daily-page",
    });
    expect(screen.getByText("2026年7月15日")).toBeVisible();
    expect(screen.getByRole("heading", { level: 2, name: "当日金日" })).toBeVisible();
    expect(screen.getByText("这份日期内容已更新")).toBeVisible();
    expect(screen.getAllByText("红色")[0]).toBeVisible();
    expect(screen.getAllByText("绿色")[0]).toBeVisible();
    expect(screen.getAllByText("白色")[0]).toBeVisible();
    expect(screen.queryByText("当前时辰")).not.toBeInTheDocument();
    expect(screen.getByRole("link", { name: "查看2026-07-15穿搭" })).toHaveAttribute(
      "href",
      "/daily/2026-07-15?channelId=user_share",
    );
    expect(analyticsReporterMock).toHaveBeenNthCalledWith(1, {
      channelId: "user_share",
      contentVersion: "fd-20260715-r4",
      eventName: "view_daily_look",
      fortuneDate: "2026-07-15",
      referralId: null,
      sourceContentVersion: null,
    });
    expect(analyticsReporterMock).toHaveBeenNthCalledWith(2, {
      channelId: "user_share",
      contentVersion: "fd-20260715-r4",
      eventName: "share_link_landing_view",
      fortuneDate: "2026-07-15",
      referralId: "referral:aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
      sourceContentVersion: "fd-20260715-r3",
    });
    expect(analyticsReporterMock).toHaveBeenCalledTimes(2);
  });

  it("日历链接按日期读取内容，切月份不会伪造已发布状态", async () => {
    render(
      await DailyPage({
        params: Promise.resolve({ fortuneDate: "2026-07-15" }),
        searchParams: Promise.resolve({}),
      }),
    );
    expect(screen.getByRole("link", { name: "查看2026-07-14穿搭" })).toHaveAttribute(
      "href",
      "/daily/2026-07-14",
    );
    fireEvent.click(screen.getByRole("button", { name: "日历" }));
    expect(screen.getByRole("link", { name: "查看2026-07-01穿搭" })).toHaveAttribute(
      "href",
      "/daily/2026-07-01",
    );
    fireEvent.click(screen.getByRole("button", { name: "下个月" }));
    expect(screen.getByRole("link", { name: "查看2026-08-01穿搭" })).toBeVisible();
    expect(screen.getByText(/后天起穿搭暂不开放/)).toBeVisible();
  });

  it("does not count a crafted referral when its channel attribution is ambiguous", async () => {
    render(
      await DailyPage({
        params: Promise.resolve({ fortuneDate: "2026-07-15" }),
        searchParams: Promise.resolve({
          channelId: ["user_share", "organic"],
          referralId: "referral:aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
        }),
      }),
    );

    expect(analyticsReporterMock).toHaveBeenCalledWith({
      channelId: "organic",
      contentVersion: "fd-20260715-r4",
      eventName: "view_daily_look",
      fortuneDate: "2026-07-15",
      referralId: null,
      sourceContentVersion: null,
    });
  });

  it("records a poster landing separately while preserving the ordinary daily view", async () => {
    render(
      await DailyPage({
        params: Promise.resolve({ fortuneDate: "2026-07-15" }),
        searchParams: Promise.resolve({
          channelId: "user_share",
          expectedContentVersion: "fd-20260715-r3",
          referralId: "poster-job-00000001",
          referralKind: "poster",
        }),
      }),
    );

    expect(analyticsReporterMock).toHaveBeenNthCalledWith(1, {
      channelId: "user_share",
      contentVersion: "fd-20260715-r4",
      eventName: "view_daily_look",
      fortuneDate: "2026-07-15",
      referralId: null,
      sourceContentVersion: null,
    });
    expect(analyticsReporterMock).toHaveBeenNthCalledWith(2, {
      channelId: "user_share",
      contentVersion: "fd-20260715-r4",
      eventName: "poster_landing_view",
      fortuneDate: "2026-07-15",
      referralId: "poster-job-00000001",
      sourceContentVersion: "fd-20260715-r3",
    });
    expect(analyticsReporterMock).toHaveBeenCalledTimes(2);
  });

  it("shows one safe state when the target is not public", async () => {
    loadDailyResultMock.mockResolvedValue({ kind: "unavailable" });

    render(
      await DailyPage({
        params: Promise.resolve({ fortuneDate: "2026-07-15" }),
        searchParams: Promise.resolve({
          expectedContentVersion: "old-private-version",
        }),
      }),
    );

    const status = screen.getByRole("status");
    expect(status).toHaveTextContent("该日期内容暂时无法查看");
    expect(status).not.toHaveTextContent(/old-private-version|draft|withdrawn|草稿|下线/iu);
    expect(screen.queryByText("红色")).not.toBeInTheDocument();
    expect(screen.getAllByRole("link", { name: /查看当前内容|查看今日参考/ })[0]).toHaveAttribute(
      "href",
      expect.stringMatching(/^\/(?:\?channelId=\w+)?$/),
    );
  });

  it("shows an explicit safe landing when the historical share has expired", async () => {
    loadDailyResultMock.mockResolvedValue({ kind: "expired" });

    render(
      await DailyPage({
        params: Promise.resolve({ fortuneDate: "2026-04-01" }),
        searchParams: Promise.resolve({
          expectedContentVersion: "fd-20260401-r1",
        }),
      }),
    );

    const status = screen.getByRole("status");
    expect(status).toHaveTextContent("历史内容已下线");
    expect(status).toHaveTextContent("2026-04-01");
    expect(status).not.toHaveTextContent("fd-20260401-r1");
    expect(screen.queryByText("红色")).not.toBeInTheDocument();
    expect(screen.getByRole("link", { name: "回到今日参考" })).toHaveAttribute("href", "/");
  });

  it("fails closed when the expected version query is ambiguous", async () => {
    render(
      await DailyPage({
        params: Promise.resolve({ fortuneDate: "2026-07-15" }),
        searchParams: Promise.resolve({
          expectedContentVersion: ["fd-20260715-r3", "fd-20260715-r4"],
        }),
      }),
    );

    expect(loadDailyResultMock).not.toHaveBeenCalled();
    expect(screen.getByRole("status")).toHaveTextContent("该日期内容暂时无法查看");
  });
});
