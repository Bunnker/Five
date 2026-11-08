import { afterEach, describe, expect, it, vi } from "vitest";
import { publicTransport } from "./public-transport";

vi.mock("../config", () => ({ apiOrigin: "https://api.five.test" }));

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("公开内容请求", () => {
  it("分享落地的微信请求即使未回调，也在有限时间退出加载", async () => {
    vi.useFakeTimers();
    const abort = vi.fn();
    const request = vi.fn(() => ({ abort }));
    vi.stubGlobal("wx", { request });

    const result = publicTransport("/api/v1/daily/2026-09-24?channelId=wechat_share");
    expect(request).toHaveBeenCalledWith(
      expect.objectContaining({
        url: "https://api.five.test/api/v1/daily/2026-09-24?channelId=wechat_share",
        timeout: 8_000,
      }),
    );
    const rejected = expect(result).rejects.toThrow("内容请求超时");
    await vi.advanceTimersByTimeAsync(9_000);
    await rejected;
    expect(abort).toHaveBeenCalledOnce();
  });

  it("正常响应立即完成且不被后续超时覆盖", async () => {
    vi.useFakeTimers();
    const abort = vi.fn();
    vi.stubGlobal("wx", {
      request: ({ success }: { success: (value: unknown) => void }) => {
        success({
          statusCode: 200,
          data: { ok: true },
          header: { "Cache-Control": "s-maxage=60" },
        });
        return { abort };
      },
    });
    await expect(publicTransport("/api/v1/today")).resolves.toMatchObject({
      status: 200,
      data: { ok: true },
      headers: { "Cache-Control": "s-maxage=60" },
    });
    await vi.advanceTimersByTimeAsync(9_000);
    expect(abort).not.toHaveBeenCalled();
  });
});
