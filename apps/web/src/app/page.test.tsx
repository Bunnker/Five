import { render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import HomePage from "./page";
import { publicCalendarFixture } from "../test-fixtures/public-calendar";

const mocks = vi.hoisted(() => ({
  headers: vi.fn(),
  loadTodayResult: vi.fn(),
}));

vi.mock("next/headers", () => ({ headers: mocks.headers }));
vi.mock("../lib/today", () => ({ loadTodayResult: mocks.loadTodayResult }));
vi.mock("../components/today-page-state", () => ({
  TodayPageState: ({
    calendarSummary,
    channelId,
    result,
  }: {
    calendarSummary?: { days: Array<{ dayElementLabel: string }> } | null;
    channelId: string;
    result: { kind: string };
  }) => (
    <main
      data-calendar-elements={calendarSummary?.days.map((day) => day.dayElementLabel).join("")}
      data-channel-id={channelId}
      data-result-kind={result.kind}
    >
      homepage state
    </main>
  ),
}));

describe("HomePage", () => {
  afterEach(() => {
    vi.clearAllMocks();
    vi.unstubAllGlobals();
  });

  it("provides the seven server calendar elements on the first render", async () => {
    mocks.headers.mockResolvedValue(new Headers());
    mocks.loadTodayResult.mockResolvedValue({
      kind: "ready",
      snapshot: {
        fortuneDate: "2026-09-24",
        data: { requestContext: { civilDate: "2026-09-23" } },
      },
    });
    const summary = publicCalendarFixture("2026-09-23", "2026-09-29");
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(JSON.stringify(summary), {
        headers: { "Cache-Control": "public, max-age=0, s-maxage=60, must-revalidate" },
      }),
    );
    vi.stubGlobal("fetch", fetchMock);

    render(await HomePage({ searchParams: Promise.resolve({}) }));

    expect(fetchMock).toHaveBeenCalledWith(
      expect.objectContaining({ search: "?startDate=2026-09-23&endDate=2026-09-29" }),
      expect.objectContaining({ cache: "no-store" }),
    );
    expect(screen.getByRole("main")).toHaveAttribute(
      "data-calendar-elements",
      summary.days.map((day) => day.dayElementLabel).join(""),
    );
  });

  it("passes the edge request id and the complete loader result to the client state boundary", async () => {
    mocks.headers.mockResolvedValue(new Headers({ "x-request-id": "edge-request-123" }));
    mocks.loadTodayResult.mockResolvedValue({ kind: "refresh_failed", reason: "network" });

    render(await HomePage({ searchParams: Promise.resolve({ channelId: "wechat_official" }) }));

    expect(mocks.loadTodayResult).toHaveBeenCalledWith({ requestId: "edge-request-123" });
    expect(screen.getByRole("main")).toHaveAttribute("data-result-kind", "refresh_failed");
    expect(screen.getByRole("main")).toHaveAttribute("data-channel-id", "wechat_official");
  });

  it("does not require an incoming request id", async () => {
    mocks.headers.mockResolvedValue(new Headers());
    mocks.loadTodayResult.mockResolvedValue({ kind: "content_not_ready", retryAfterSeconds: null });

    render(await HomePage({ searchParams: Promise.resolve({}) }));

    expect(mocks.loadTodayResult).toHaveBeenCalledWith({ requestId: null });
    expect(screen.getByRole("main")).toHaveAttribute("data-result-kind", "content_not_ready");
    expect(screen.getByRole("main")).toHaveAttribute("data-channel-id", "organic");
  });

  it.each([[" padded "], [["organic", "wechat_official"]]])(
    "falls back to organic for an invalid channel query",
    async (channelId) => {
      mocks.headers.mockResolvedValue(new Headers());
      mocks.loadTodayResult.mockResolvedValue({
        kind: "content_not_ready",
        retryAfterSeconds: null,
      });

      render(await HomePage({ searchParams: Promise.resolve({ channelId }) }));

      expect(screen.getByRole("main")).toHaveAttribute("data-channel-id", "organic");
    },
  );
});
