import { afterEach, describe, expect, it, vi } from "vitest";
import { dailyContentFixture } from "../../../web/src/test-fixtures/daily-content";
import { homeContent } from "./home-model";
import {
  ContentSession,
  contentPath,
  loadContent,
  normalizeEntry,
  representationTtl,
  sharePath,
  type HttpResponse,
  type LoadResult,
  type ViewState,
} from "./content";

function response(overrides: Partial<HttpResponse> = {}): HttpResponse {
  return {
    status: 200,
    data: {
      requestContext: {
        civilDate: "2026-08-07",
        fortuneDate: "2026-08-07",
        shichen: "午",
        crossedDayBoundary: false,
      },
      publicContentContext: { servedFortuneDate: "2026-08-07", advancedFromCivilDate: false },
      content: dailyContentFixture(),
    },
    headers: { "Cache-Control": "public, max-age=0, s-maxage=60, must-revalidate" },
    elapsedMs: 50,
    ...overrides,
  };
}
const origin = "https://api.five.test";

describe("小程序公开内容读取", () => {
  it("首页缩略图与详情使用不同轻量规格，不改第三方图片地址", async () => {
    const content = dailyContentFixture();
    const first = content.looks[0]!;
    first.coverImage.url = `/api/v1/image-assets/${first.coverImage.assetId}`;
    const external = content.looks[1]!.coverImage.url;
    const result = await loadContent(
      {},
      async () => response({ data: { ...(response().data as object), content } }),
      origin,
    );
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.view.looks[0]!.thumbnailUrl).toBe(
      `${origin}${first.coverImage.url}?variant=thumbnail`,
    );
    expect(result.view.looks[0]!.imageUrl).toBe(`${origin}${first.coverImage.url}?variant=display`);
    expect(result.view.looks[1]!.imageUrl).toBe(external);
    expect(result.view.looks[1]!.thumbnailUrl).toBe(external);
  });
  it("explains that future dates show only their base element", async () => {
    const result = await loadContent(
      { fortuneDate: "2026-09-25" },
      async () => ({
        status: 404,
        data: {
          error: {
            code: "CONTENT_NOT_FOUND",
            details: { availability: "future" },
          },
        },
        headers: {},
        elapsedMs: 10,
      }),
      origin,
    );
    expect(result).toEqual({
      ok: false,
      message: "该日期暂未开放穿搭，请选择未来30日内的日期。",
    });
  });

  it("shows the WeChat request failure only in a development preview", async () => {
    const send = async () => Promise.reject({ errMsg: "request:fail url not in domain list" });
    expect(await loadContent({}, send, origin)).toEqual({
      ok: false,
      message: "暂时无法加载，请检查网络后重试。",
    });
    expect(await loadContent({}, send, origin, true)).toEqual({
      ok: false,
      message: "网络诊断：request:fail url not in domain list",
    });
  });
  it("按公开人工依据展示五行标记并保留原始历法说明", async () => {
    const content = dailyContentFixture();
    content.colorBasis = { mode: "manual", element: "wood", elementLabel: "木" };
    const result = await loadContent(
      {},
      async () => response({ data: { ...(response().data as object), content } }),
      origin,
    );
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const model = homeContent(result.view);
    expect(model.heroElementLabel).toBe("木");
    expect(model.heroBasisNotice).toBe(
      `人工配色依据 · 历法日五行为${content.calendar.dayElementLabel}`,
    );
    expect(result.view.calendar).toEqual(content.calendar);
  });
  it("展示服务端五档和色名，浅色沿用网页配色，不使用设备日期", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2035-01-01"));
    const result = await loadContent({}, async () => response(), origin);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.view.date).toBe("2026-08-07");
    expect(result.view.tiers.map((tier) => tier.algorithmLabel)).toEqual([
      "大吉",
      "次吉",
      "平",
      "较差",
      "不利",
    ]);
    expect(result.view.tiers.map((tier) => tier.actionable)).toEqual([
      true,
      true,
      true,
      false,
      false,
    ]);
    expect(
      result.view.tiers.flatMap((tier) => tier.colors).find((color) => color.colorCode === "white"),
    ).toMatchObject({ name: "白色", value: "#fffef9", isLight: true });
    expect(
      result.view.tiers.flatMap((tier) => tier.colors).find((color) => color.colorCode === "red"),
    ).toMatchObject({ name: "红色", value: "#c63d32", isLight: false });
    expect(result.view.looks).toHaveLength(2);
  });

  it("把公共日运、三个数字和三个生肖随同选定日期投影到首页视图", async () => {
    const content = dailyContentFixture("2026-08-07");
    content.publicDaily = {
      fortune: {
        title: "稳中有进",
        summary: "先稳住节奏，再把一件重要的事推进到底。",
        action: "减少分心，给手头事项留出完整时间。",
        disclaimer: "公共日期内容，仅供传统文化参考。",
        algorithmVersion: "public-daily-fortune-v1",
      },
      numbers: {
        algorithmVersion: "date-seed-sha256-v1-compatible",
        count: 3,
        pool: 49,
        values: [5, 36, 46],
      },
      zodiacs: {
        algorithmVersion: "daily-zodiac-relations-v1",
        items: [
          { name: "兔", iconKey: "zodiac-兔" },
          { name: "虎", iconKey: "zodiac-虎" },
          { name: "马", iconKey: "zodiac-马" },
        ],
      },
    };
    const result = await loadContent(
      { fortuneDate: content.fortuneDate },
      async () =>
        response({
          data: {
            requestedFortuneDate: content.fortuneDate,
            content,
            resolution: { servedContentVersion: content.versions.contentVersion },
          },
        }),
      origin,
    );
    expect(result).toMatchObject({
      ok: true,
      view: {
        date: "2026-08-07",
        publicDaily: {
          numbers: { values: [5, 36, 46] },
          zodiacs: { items: [{ name: "兔" }, { name: "虎" }, { name: "马" }] },
        },
      },
    });
    if (!result.ok) return;
    expect(result.view.publicDaily?.zodiacs.items[0]?.iconPath).toBe("/assets/zodiac/rabbit.svg");
  });

  it("把缺失或不足三项的公共日运标记为不可用，不渲染样例", async () => {
    const content = dailyContentFixture("2026-08-07");
    content.publicDaily = {
      fortune: {
        title: "稳中有进",
        summary: "公共日运",
        action: "按节奏推进",
        disclaimer: "公共日期内容，仅供传统文化参考。",
        algorithmVersion: "public-daily-fortune-v1",
      },
      numbers: {
        algorithmVersion: "date-seed-sha256-v1-compatible",
        count: 3,
        pool: 49,
        values: [5, 36] as unknown as [number, number, number],
      },
      zodiacs: {
        algorithmVersion: "daily-zodiac-relations-v1",
        items: [
          { name: "兔", iconKey: "zodiac-兔" },
          { name: "虎", iconKey: "zodiac-虎" },
        ] as unknown as [
          { name: "兔"; iconKey: "zodiac-兔" },
          { name: "虎"; iconKey: "zodiac-虎" },
          { name: "马"; iconKey: "zodiac-马" },
        ],
      },
    };
    const result = await loadContent(
      { fortuneDate: content.fortuneDate },
      async () =>
        response({
          data: {
            requestedFortuneDate: content.fortuneDate,
            content,
            resolution: { servedContentVersion: content.versions.contentVersion },
          },
        }),
      origin,
    );
    expect(result).toMatchObject({ ok: true, view: { publicDaily: null } });
  });

  it("直接消费服务端在 18:00 提前交付的日期，不再次推进", async () => {
    const r = response();
    const content = dailyContentFixture("2026-08-08");
    r.data = {
      content,
      requestContext: {
        civilDate: "2026-08-07",
        fortuneDate: "2026-08-07",
        shichen: "酉",
        crossedDayBoundary: false,
      },
      publicContentContext: { servedFortuneDate: "2026-08-08", advancedFromCivilDate: true },
    };
    const result = await loadContent({}, async () => r, origin);
    expect(result).toMatchObject({
      ok: true,
      view: { date: "2026-08-08", notice: "已为你准备下一日的穿搭内容" },
    });
  });

  it.each([1, 5, 60])("消费服务端 %i 秒边界，并扣除 Age 和在途时间", (seconds) => {
    const r = response({
      headers: { "cache-control": `public, max-age=0, s-maxage=${seconds}`, Age: 1 },
      elapsedMs: 100,
    });
    expect(representationTtl(r)).toBe(Math.max(0, seconds * 1000 - 2100));
  });

  it.each([
    {},
    { "Cache-Control": "no-store" },
    { "Cache-Control": "public, s-maxage=60", Age: "invalid" },
    { "Cache-Control": "public, s-maxage=60", Age: 60 },
  ])("拒绝没有有效展示期限的表示", async (headers) => {
    const result = await loadContent({}, async () => response({ headers }), origin);
    expect(result.ok).toBe(false);
  });

  it("旧分享整体切换至安全版本，详情和再次分享使用同一日期与版本", async () => {
    const content = dailyContentFixture("2026-08-07", "version-current");
    const entry = {
      fortuneDate: content.fortuneDate,
      expectedContentVersion: "version-old",
      lookId: "look-primary",
    };
    const send = vi.fn(async () =>
      response({
        data: {
          requestedFortuneDate: content.fortuneDate,
          content,
          resolution: {
            expectedContentVersion: "version-old",
            servedContentVersion: "version-current",
            versionChanged: true,
            reason: "replaced",
          },
        },
      }),
    );
    const result = await loadContent(entry, send, origin);
    expect(send).toHaveBeenCalledWith(
      "/api/v1/daily/2026-08-07?channelId=wechat_share&expectedContentVersion=version-old",
    );
    expect(result).toMatchObject({
      ok: true,
      view: { version: "version-current", selectedLook: { lookId: "look-primary" } },
    });
    if (result.ok)
      expect(sharePath(result.view, "look-primary")).toBe(
        "/pages/look/index?fortuneDate=2026-08-07&expectedContentVersion=version-current&lookId=look-primary",
      );
  });

  it("频道上下文进入接口、缓存回流和分享路径，不能与另一频道混用", async () => {
    const content = dailyContentFixture("2026-08-07", "version-men");
    content.audience = "men";
    const entry = normalizeEntry({
      fortuneDate: "2026-08-07",
      expectedContentVersion: "version-men",
      audience: "men",
    });
    expect(entry).toEqual({
      fortuneDate: "2026-08-07",
      expectedContentVersion: "version-men",
      lookId: undefined,
      audience: "men",
    });
    expect(contentPath(entry!)).toBe(
      "/api/v1/daily/2026-08-07?channelId=wechat_share&expectedContentVersion=version-men&audience=men",
    );
    const result = await loadContent(
      entry!,
      async () =>
        response({
          data: {
            requestedFortuneDate: content.fortuneDate,
            content,
            resolution: {
              expectedContentVersion: "version-men",
              servedContentVersion: "version-men",
              versionChanged: false,
              reason: "current",
            },
          },
        }),
      origin,
    );
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.view.audience).toBe("men");
    expect(sharePath(result.view)).toContain("audience=men");
    expect(normalizeEntry({ fortuneDate: "2026-08-07", audience: "children" })).toBeNull();
  });

  it("历史内容的零共享缓存仍允许新响应展示，今日零期限和缓存旧历史响应不展示", () => {
    const r = response({
      headers: { "Cache-Control": "public, max-age=0, s-maxage=0, must-revalidate" },
    });
    expect(representationTtl(r, true)).toBe(58_950);
    expect(representationTtl(r)).toBe(0);
    expect(representationTtl({ ...r, headers: { ...r.headers, Age: 1 } }, true)).toBe(0);
  });

  it.each(["VERSION_WITHDRAWN", "PUBLIC_ACCESS_STOPPED", "CONTENT_NOT_READY"])(
    "%s 不展示旧内容或服务器内部错误",
    async (code) => {
      expect(
        await loadContent(
          {},
          async () => response({ status: 503, data: { code, message: "internal secret" } }),
          origin,
        ),
      ).toMatchObject({ ok: false });
      expect(
        JSON.stringify(
          await loadContent(
            {},
            async () => response({ status: 503, data: { code, message: "internal secret" } }),
            origin,
          ),
        ),
      ).not.toContain("internal secret");
    },
  );

  it("不接受缺少日期的详情参数，编码版本查询参数", () => {
    expect(normalizeEntry({ lookId: "look" })).toBeNull();
    expect(normalizeEntry({ fortuneDate: "../admin" })).toBeNull();
    expect(contentPath({ fortuneDate: "2026-08-07", expectedContentVersion: "a&b" })).toContain(
      "a%26b",
    );
  });

  it("响应内容与公开交付日期不一致时拒绝展示", async () => {
    const r = response();
    r.data = {
      content: dailyContentFixture(),
      publicContentContext: { servedFortuneDate: "2026-08-08" },
    };
    expect((await loadContent({}, async () => r, origin)).ok).toBe(false);
  });
});

afterEach(() => vi.useRealTimers());

describe("前后台与过期行为", () => {
  const timer = {
    schedule: (callback: () => void, delay: number) => Number(setTimeout(callback, delay)),
    cancel: (id: number) => clearTimeout(id),
  };

  it("到期立即清空整包，更新失败也不能复用旧内容", async () => {
    vi.useFakeTimers();
    const fresh = await loadContent({}, async () => response(), origin);
    const load = vi
      .fn<() => Promise<LoadResult>>()
      .mockResolvedValueOnce(fresh)
      .mockResolvedValue({ ok: false, message: "未就绪" });
    const states: ViewState[] = [];
    const session = new ContentSession(load, (s) => states.push(s), timer);
    await session.show();
    expect(session.view).not.toBeNull();
    await vi.advanceTimersByTimeAsync(58_950);
    expect(load).toHaveBeenCalledTimes(2);
    expect(session.view).toBeNull();
    expect(states.at(-1)).toEqual({ status: "error", view: null, message: "未就绪" });
  });

  it("短时有效的预取内容立即显示，到期仍重新读取服务端", async () => {
    vi.useFakeTimers();
    const fresh = await loadContent({}, async () => response(), origin);
    if (!fresh.ok) throw new Error("Expected public content");
    const load = vi.fn<() => Promise<LoadResult>>().mockResolvedValue({
      ok: false,
      message: "内容已撤回",
    });
    const states: ViewState[] = [];
    const session = new ContentSession(load, (state) => states.push(state), timer);
    await session.show({ ...fresh, ttlMs: 1_000 });
    expect(states.at(-1)?.status).toBe("ready");
    expect(load).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1_000);
    expect(load).toHaveBeenCalledOnce();
    expect(states.at(-1)).toEqual({ status: "error", view: null, message: "内容已撤回" });
    session.hide();
  });

  it("分享后回到详情时只在剩余有效期内保留内容，后台核对失败立即撤下", async () => {
    vi.useFakeTimers();
    const fresh = await loadContent({}, async () => response(), origin);
    if (!fresh.ok) throw new Error("Expected public content");
    let complete!: (value: LoadResult) => void;
    const load = vi.fn(
      () =>
        new Promise<LoadResult>((resolve) => {
          complete = resolve;
        }),
    );
    const states: ViewState[] = [];
    const session = new ContentSession(load, (state) => states.push(state), timer);
    await session.show({ ...fresh, ttlMs: 5_000 });
    session.suspend();
    await vi.advanceTimersByTimeAsync(1_000);

    const recheck = session.show();
    expect(load).toHaveBeenCalledOnce();
    expect(session.view).toBe(fresh.view);
    expect(states.at(-1)?.status).toBe("ready");

    complete({ ok: false, message: "内容已撤回" });
    await recheck;
    expect(session.view).toBeNull();
    expect(states.at(-1)).toEqual({ status: "error", view: null, message: "内容已撤回" });
    session.hide();
  });

  it("返回后服务端迟迟未响应时，到原有效期必须收起旧内容", async () => {
    vi.useFakeTimers();
    const fresh = await loadContent({}, async () => response(), origin);
    if (!fresh.ok) throw new Error("Expected public content");
    let complete!: (value: LoadResult) => void;
    const load = vi.fn(
      () =>
        new Promise<LoadResult>((resolve) => {
          complete = resolve;
        }),
    );
    const states: ViewState[] = [];
    const session = new ContentSession(load, (state) => states.push(state), timer);
    await session.show({ ...fresh, ttlMs: 2_000 });
    session.suspend();
    const recheck = session.show();
    expect(session.view).toBe(fresh.view);
    await vi.advanceTimersByTimeAsync(2_000);
    expect(session.view).toBeNull();
    expect(states.at(-1)?.status).toBe("loading");
    complete({ ok: false, message: "网络失败" });
    await recheck;
    expect(states.at(-1)?.status).toBe("error");
    session.hide();
  });

  it("隐藏后的响应不会显示，重新进入强制重新请求", async () => {
    const fresh = await loadContent({}, async () => response(), origin);
    let complete!: (value: LoadResult) => void;
    const load = vi
      .fn()
      .mockImplementationOnce(
        () =>
          new Promise<LoadResult>((resolve) => {
            complete = resolve;
          }),
      )
      .mockResolvedValue(fresh);
    const session = new ContentSession(load, () => {}, timer);
    const first = session.show();
    session.hide();
    complete(fresh);
    await first;
    expect(session.view).toBeNull();
    await session.show();
    expect(load).toHaveBeenCalledTimes(2);
    expect(session.view).not.toBeNull();
    session.hide();
  });

  it("较早的慢响应不能覆盖较新的失败结果", async () => {
    const fresh = await loadContent({}, async () => response(), origin);
    let complete!: (value: LoadResult) => void;
    const load = vi
      .fn()
      .mockImplementationOnce(
        () =>
          new Promise<LoadResult>((resolve) => {
            complete = resolve;
          }),
      )
      .mockResolvedValue({ ok: false, message: "内容已撤回" });
    const session = new ContentSession(load, () => {}, timer);
    const first = session.show();
    await session.refresh();
    complete(fresh);
    await first;
    expect(session.view).toBeNull();
    session.hide();
  });
});
