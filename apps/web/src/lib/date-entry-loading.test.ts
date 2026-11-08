import { describe, expect, it, vi } from "vitest";
const { daily, today } = vi.hoisted(() => ({ daily: vi.fn(), today: vi.fn() }));
vi.mock("./daily", () => ({ loadDaily: daily }));
vi.mock("./today", () => ({ loadToday: today }));
import { loadEntryContent, resolveTodayEntry, entryReturnHref } from "./today-entry";
import type { PublicDailyContentData } from "./today";
describe("dated page continuity", () => {
  it("reads the selected future day, supplies organic, and retains stale-day navigation", async () => {
    const params = { fortuneDate: "2026-12-31", expectedContentVersion: "version-old" };
    const content = { content: { fortuneDate: params.fortuneDate } } as PublicDailyContentData;
    daily.mockResolvedValue(content);
    expect(await loadEntryContent(params, { requestId: "request-date" })).toBe(content);
    expect(daily).toHaveBeenCalledWith({ ...params, requestId: "request-date" });
    expect(today).not.toHaveBeenCalled();
    expect(
      resolveTodayEntry(content, params, { contentVersion: "version-old", requireChannelId: true }),
    ).toMatchObject({ status: "ready", channelId: "organic" });
    expect(resolveTodayEntry(content, params, { contentVersion: "version-new" })).toEqual({
      status: "stale",
    });
    expect(entryReturnHref(params)).toBe("/daily/2026-12-31");
    expect(
      resolveTodayEntry(
        content,
        { ...params, channelId: ["organic"] },
        { contentVersion: "version-old" },
      ),
    ).toEqual({ status: "invalid" });
  });
});
