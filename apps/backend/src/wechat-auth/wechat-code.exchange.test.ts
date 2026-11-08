import { describe, expect, it, vi } from "vitest";

import { WechatHttpCodeExchange } from "./wechat-code.exchange";

const environment = {
  FIVE_WECHAT_APP_ID: "wx-test-only",
  FIVE_WECHAT_APP_SECRET: "test-app-secret",
};
function client(body: unknown, status = 200) {
  const request = vi
    .fn<typeof fetch>()
    .mockResolvedValue(new Response(JSON.stringify(body), { status }));
  return { request, exchange: new WechatHttpCodeExchange(environment, request) };
}

describe("WeChat code2Session adapter", () => {
  it("sends code to the fixed official endpoint once and returns only openid internally", async () => {
    const { exchange, request } = client({
      openid: "private-openid",
      session_key: "discard-me",
      unionid: "discard-too",
    });
    expect(await exchange.exchange("one-time-code")).toEqual({
      kind: "authenticated",
      openId: "private-openid",
    });
    expect(request).toHaveBeenCalledTimes(1);
    const [input, options] = request.mock.calls[0]!;
    expect(input).toBeInstanceOf(URL);
    const url = input as URL;
    expect(url.origin + url.pathname).toBe("https://api.weixin.qq.com/sns/jscode2session");
    expect(url.searchParams.get("appid")).toBe("wx-test-only");
    expect(url.searchParams.get("secret")).toBe("test-app-secret");
    expect(url.searchParams.get("js_code")).toBe("one-time-code");
    expect(url.searchParams.get("grant_type")).toBe("authorization_code");
    expect(options).toMatchObject({
      method: "GET",
      redirect: "error",
      signal: expect.any(AbortSignal),
    });
  });
  it.each([40029, 40163, 40226])("maps unusable code %s", async (errcode) => {
    expect(await client({ errcode, errmsg: "private error" }).exchange.exchange("x")).toEqual({
      kind: "invalid_code",
    });
  });
  it.each([
    { errcode: -1 },
    { errcode: 45011 },
    { errcode: 40013 },
    { errcode: 40125 },
    { errcode: "0", openid: "fake" },
    {},
    null,
    [],
  ])("safely maps unavailable upstream", async (body) => {
    expect(await client(body).exchange.exchange("x")).toEqual({ kind: "unavailable" });
  });
  it("does not request when credentials are missing", async () => {
    const request = vi.fn<typeof fetch>();
    const exchange = new WechatHttpCodeExchange({ FIVE_WECHAT_APP_ID: "wx-only" }, request);
    expect(exchange.appId).toBeNull();
    expect(await exchange.exchange("x")).toEqual({ kind: "unavailable" });
    expect(request).not.toHaveBeenCalled();
  });
  it("does not retry transport failures or leak their message", async () => {
    const request = vi
      .fn<typeof fetch>()
      .mockRejectedValue(new Error("test-app-secret upstreamURL"));
    expect(await new WechatHttpCodeExchange(environment, request).exchange("x")).toEqual({
      kind: "unavailable",
    });
    expect(request).toHaveBeenCalledTimes(1);
  });
  it("bounds response bytes and rejects invalid JSON/non-success HTTP", async () => {
    expect(await client({ openid: "x", extra: "x".repeat(16_384) }).exchange.exchange("x")).toEqual(
      { kind: "unavailable" },
    );
    expect(await client({}, 503).exchange.exchange("x")).toEqual({ kind: "unavailable" });
    const request = vi.fn<typeof fetch>().mockResolvedValue(new Response("not-json"));
    expect(await new WechatHttpCodeExchange(environment, request).exchange("x")).toEqual({
      kind: "unavailable",
    });
  });
});
