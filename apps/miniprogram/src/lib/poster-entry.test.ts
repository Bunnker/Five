import { describe, it, expect, vi } from "vitest";
import { dailyContentFixture } from "../../../web/src/test-fixtures/daily-content";
import { loadContent, normalizeEntry } from "./content";
import { shouldIntroduce } from "./onboarding";

describe("海报码公开落地", () => {
  it("recognizes fortune scenes and rejects a mismatched landing type before reading content", async () => {
    const scene = "20260807." + "a".repeat(20) + "f";
    const entry = normalizeEntry({ scene })!;
    expect(entry.kind).toBe("fortune");
    expect(normalizeEntry({ scene, kind: "outfit" })).toBeNull();
    expect(normalizeEntry({ scene: `${scene}m` })).toBeNull();
    expect(normalizeEntry({ kind: "personal" })).toBeNull();
    const content = dailyContentFixture();
    const transport = vi.fn().mockResolvedValue({
      status: 200,
      data: {
        fortuneDate: content.fortuneDate,
        kind: "outfit",
        sourceVersionMatches: true,
        content,
      },
      headers: {},
      elapsedMs: 0,
    });
    expect((await loadContent(entry, transport, "https://api.five.test")).ok).toBe(false);
    expect(transport).toHaveBeenCalledTimes(1);
  });

  it("re-reads fortune scene content with normal safety TTL while keeping the selected date", async () => {
    const content = dailyContentFixture();
    const transport = vi
      .fn()
      .mockResolvedValueOnce({
        status: 200,
        data: {
          fortuneDate: content.fortuneDate,
          kind: "fortune",
          sourceVersionMatches: true,
          content,
        },
        headers: {},
        elapsedMs: 0,
      })
      .mockResolvedValueOnce({
        status: 200,
        data: {
          content,
          requestedFortuneDate: content.fortuneDate,
          resolution: { servedContentVersion: content.versions.contentVersion },
        },
        headers: { "cache-control": "public, max-age=0, s-maxage=60, must-revalidate" },
        elapsedMs: 0,
      });
    const result = await loadContent(
      normalizeEntry({ scene: "20260807." + "a".repeat(20) + "f" })!,
      transport,
      "https://api.five.test",
    );
    expect(result.ok).toBe(true);
    expect(transport.mock.calls[1]![0]).toContain(`/api/v1/daily/${content.fortuneDate}?`);
    expect(transport.mock.calls[1]![0]).not.toContain("audience");
  });
  it("retains the men's scene channel during the second safe daily read", async () => {
    const content = dailyContentFixture();
    content.audience = "men";
    content.looks = [];
    content.outfitFormulas = [];
    const transport = vi
      .fn()
      .mockResolvedValueOnce({
        status: 200,
        data: {
          fortuneDate: content.fortuneDate,
          audience: "men",
          sourceVersionMatches: true,
          content,
        },
        headers: {},
        elapsedMs: 0,
      })
      .mockResolvedValueOnce({
        status: 200,
        data: {
          content,
          requestedFortuneDate: content.fortuneDate,
          resolution: { servedContentVersion: content.versions.contentVersion },
        },
        headers: { "cache-control": "public, max-age=0, s-maxage=60, must-revalidate" },
        elapsedMs: 0,
      });
    const result = await loadContent(
      normalizeEntry({ scene: "20260807." + "b".repeat(20) + "m" })!,
      transport,
      "https://api.five.test",
    );
    expect(result.ok).toBe(true);
    expect(transport.mock.calls[1]![0]).toContain("audience=men");
    if (result.ok) expect(result.view.audience).toBe("men");
  });
  const scene = "20260807." + "a".repeat(20);
  it("解析短码，拒绝畸形输入，分享落地不插入引导", () => {
    const entry = normalizeEntry({ scene: encodeURIComponent(scene) })!;
    expect(entry).toEqual({ fortuneDate: "2026-08-07", posterScene: scene });
    expect(shouldIntroduce(entry, false, false)).toBe(false);
    expect(normalizeEntry({ scene: "%broken" })).toBeNull();
    expect(normalizeEntry({ scene: "20260807.unknown" })).toBeNull();
  });
  it("旧码重新加载普通日期接口并提示更新；完整配色保留", async () => {
    const content = dailyContentFixture();
    const transport = vi
      .fn()
      .mockResolvedValueOnce({
        status: 200,
        data: { fortuneDate: content.fortuneDate, sourceVersionMatches: false, content },
        headers: { "cache-control": "no-store" },
        elapsedMs: 0,
      })
      .mockResolvedValueOnce({
        status: 200,
        data: {
          requestedFortuneDate: content.fortuneDate,
          resolution: { servedContentVersion: content.versions.contentVersion },
          content,
        },
        headers: { "cache-control": "public, max-age=0, s-maxage=0, must-revalidate" },
        elapsedMs: 0,
      });
    const result = await loadContent(
      normalizeEntry({ scene })!,
      transport,
      "https://api.five.test",
    );
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.view.tiers).toHaveLength(5);
      expect(result.view.notice).toContain("内容已更新");
    }
    expect(transport.mock.calls[1]![0]).toContain(
      `/api/v1/daily/${content.fortuneDate}?channelId=wechat_share`,
    );
  });
  it("落地与再次读取之间下线，不展示此前解析得到的内容", async () => {
    const content = dailyContentFixture();
    const transport = vi
      .fn()
      .mockResolvedValueOnce({
        status: 200,
        data: { fortuneDate: content.fortuneDate, sourceVersionMatches: true, content },
        headers: {},
        elapsedMs: 0,
      })
      .mockResolvedValueOnce({
        status: 503,
        data: { error: { code: "PUBLIC_ACCESS_STOPPED" } },
        headers: {},
        elapsedMs: 0,
      });
    expect(
      await loadContent(normalizeEntry({ scene })!, transport, "https://api.five.test"),
    ).toEqual({ ok: false, message: "内容服务暂时关闭，请稍后再来。" });
  });
});
