import sharp from "sharp";
import { describe, it, expect, vi } from "vitest";
import {
  WechatMiniProgramCode,
  miniCodeKey,
  miniPosterKey,
  posterScene,
  posterSceneDate,
} from "./mini-program-code";

const scene = posterScene("2026-10-19", "opaque/version/?一");
const code = () =>
  sharp({ create: { width: 430, height: 430, channels: 3, background: "white" } })
    .png()
    .toBuffer();
const tokenResponse = () =>
  new Response(JSON.stringify({ access_token: "test-token", expires_in: 7200 }), {
    headers: { "content-type": "application/json" },
  });

describe("微信小程序码适配器", () => {
  it("场景长度受限，版本保持不透明，码与海报隔离应用及版本环境", () => {
    expect(scene).toHaveLength(29);
    expect(posterSceneDate(scene)).toBe("2026-10-19");
    expect(posterSceneDate("20260230." + "a".repeat(20))).toBeNull();
    expect(posterSceneDate("bad")).toBeNull();
    expect(scene).not.toContain("opaque");
    const a = new WechatMiniProgramCode("app-a", "secret");
    const b = new WechatMiniProgramCode("app-a", "secret", "trial");
    const c = new WechatMiniProgramCode("app-b", "secret");
    expect(new Set([a.scope, b.scope, c.scope]).size).toBe(3);
    expect(miniPosterKey("2026-10-19", "v1", a.scope)).not.toBe(
      miniPosterKey("2026-10-19", "v1", b.scope),
    );
    expect(miniCodeKey("2026-10-19", "v1", a.scope)).not.toContain("secret");
  });
  it("复用稳定token，固定已发布主页和真实码接口", async () => {
    const png = await code();
    const request = vi
      .fn<typeof fetch>()
      .mockImplementation(async (url) =>
        String(url).includes("stable_token")
          ? tokenResponse()
          : new Response(png, { headers: { "content-type": "image/png" } }),
      );
    const provider = new WechatMiniProgramCode("app", "private-secret", "trial", request);
    await Promise.all([provider.generate(scene), provider.generate(scene)]);
    expect(request.mock.calls.filter(([url]) => String(url).includes("stable_token"))).toHaveLength(
      1,
    );
    const options = request.mock.calls.find(([url]) =>
      String(url).includes("getwxacodeunlimit"),
    )![1]!;
    expect(JSON.parse(String(options.body))).toMatchObject({
      scene,
      page: "pages/today/index",
      check_path: true,
      env_version: "trial",
      width: 430,
    });
    expect(String(options.body)).not.toContain("secret");
    expect(request.mock.calls.every(([, opts]) => opts?.redirect === "error")).toBe(true);
  });
  it("token过期只重试一次；拒绝错误JSON和伪造图片", async () => {
    const request = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(tokenResponse())
      .mockResolvedValueOnce(
        new Response('{"errcode":42001}', { headers: { "content-type": "application/json" } }),
      )
      .mockResolvedValueOnce(tokenResponse())
      .mockResolvedValueOnce(
        new Response('{"errcode":40001}', { headers: { "content-type": "application/json" } }),
      );
    await expect(
      new WechatMiniProgramCode("app", "secret", "release", request).generate(scene),
    ).rejects.toThrow("WeChat code unavailable");
    expect(request).toHaveBeenCalledTimes(4);
    const corrupt = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(tokenResponse())
      .mockResolvedValueOnce(
        new Response("bad-image", { headers: { "content-type": "image/png" } }),
      );
    await expect(
      new WechatMiniProgramCode("app", "secret", "release", corrupt).generate(scene),
    ).rejects.toThrow();
  });
});
