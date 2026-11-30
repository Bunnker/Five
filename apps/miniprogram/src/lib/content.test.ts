import { afterEach, describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import { isPublicDailySummary } from "@five/api-contract/public-daily";
import { dailyContentFixture } from "../../../web/src/test-fixtures/daily-content";
import { libraryDualContentFixture } from "../../../web/src/test-fixtures/library-dual-content";
import { homeContent } from "./home-model";
import { designPreviewPublicDaily } from "../development/design-preview-public-daily";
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

function publicDailyV2() {
  const value: unknown = JSON.parse(
    readFileSync(
      new URL("../../../../docs/api/examples/public-daily-v2.json", import.meta.url),
      "utf8",
    ),
  );
  if (!isPublicDailySummary(value)) throw new Error("Invalid V2 fixture");
  return value;
}

describe("小程序公开内容读取", () => {
  it("consumes V2 fortune, all twelve readings and almanac from the selected stored version", async () => {
    const content = dailyContentFixture("2026-11-11");
    content.publicDaily = publicDailyV2();
    const result = await loadContent(
      { fortuneDate: content.fortuneDate },
      async () =>
        response({
          data: {
            content,
            requestedFortuneDate: content.fortuneDate,
            resolution: { servedContentVersion: content.versions.contentVersion },
          },
        }),
      origin,
    );
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.view.date).toBe(content.fortuneDate);
    expect(result.view.publicDaily?.fortune).toEqual(content.publicDaily.fortune);
    expect(result.view.publicDaily?.zodiacReadings?.algorithmVersion).toBe(
      "daily-zodiac-reading-v2",
    );
    expect(result.view.publicDaily?.zodiacReadings?.items.map(({ name }) => name)).toEqual([
      ..."鼠牛虎兔龙蛇马羊猴鸡狗猪",
    ]);
    expect(result.view.publicDaily?.zodiacReadings?.items[0]).toMatchObject({
      ...content.publicDaily.zodiacReadings!.items[0],
      iconPath: "/assets/zodiac/rat.png",
    });
    expect(result.view.publicDaily?.almanac?.yi).toEqual(content.publicDaily.almanac!.yi);
    expect(result.view.publicDaily?.numbers).toEqual(content.publicDaily.numbers);
  });

  it.each([
    "missing_readings",
    "missing_almanac",
    "v2_with_v1_readings",
    "v1_with_v2_readings",
    "invalid_reading",
    "invalid_almanac",
  ] as const)("does not display a partial or mixed V2 fortune: %s", async (change) => {
    const content = dailyContentFixture("2026-11-11");
    content.publicDaily = publicDailyV2();
    if (change === "missing_readings") delete content.publicDaily.zodiacReadings;
    if (change === "missing_almanac") delete content.publicDaily.almanac;
    if (change === "v2_with_v1_readings")
      content.publicDaily.zodiacReadings!.algorithmVersion = "daily-zodiac-reading-v1";
    if (change === "v1_with_v2_readings")
      content.publicDaily.fortune.algorithmVersion = "public-daily-fortune-v1";
    if (change === "invalid_reading") content.publicDaily.zodiacReadings!.items.pop();
    if (change === "invalid_almanac") content.publicDaily.almanac!.yi = [];
    const result = await loadContent(
      { fortuneDate: content.fortuneDate },
      async () =>
        response({
          data: {
            content,
            requestedFortuneDate: content.fortuneDate,
            resolution: { servedContentVersion: content.versions.contentVersion },
          },
        }),
      origin,
    );
    expect(result).toMatchObject({ ok: true, view: { publicDaily: null } });
    if (result.ok) expect(result.view.looks).toHaveLength(content.looks.length);
  });

  it.each(["women", "men"] as const)(
    "保留%s频道三套真实双色方案，不要求虚构单色或三色",
    async (audience) => {
      const content = libraryDualContentFixture(audience);
      const result = await loadContent(
        { audience },
        async () => response({ data: { ...(response().data as object), content } }),
        origin,
      );
      expect(result.ok).toBe(true);
      if (!result.ok) return;
      expect(result.view.looks).toHaveLength(3);
      expect(result.view.formulas.map((formula) => formula.kind)).toEqual(["dual", "dual", "dual"]);
      expect(result.view.looks.every((look) => look.audience.code === `adult_${audience}`)).toBe(
        true,
      );
      expect(sharePath(result.view)).toContain(`audience=${audience}`);
    },
  );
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
    expect(result.view.publicDaily?.zodiacs.items[0]?.iconPath).toBe("/assets/zodiac/rabbit.png");
    expect(result.view.publicDaily?.zodiacReadings).toBeNull();
    expect(result.view.publicDaily?.almanac).toBeNull();
  });

  it("方位与宜忌直接消费服务端原文，不改词或截断事项", async () => {
    const content = dailyContentFixture("2026-08-09");
    content.publicDaily = structuredClone(designPreviewPublicDaily[content.fortuneDate]);
    const almanac = content.publicDaily.almanac!;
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
        date: content.fortuneDate,
        publicDaily: {
          almanac: { ...almanac, yiText: almanac.yi.join("、"), jiText: almanac.ji.join("、") },
        },
      },
    });
  });

  it("宜忌的无事项标记原样展示，不转换为空列表或补造建议", async () => {
    const content = dailyContentFixture("2026-08-09");
    content.publicDaily = structuredClone(designPreviewPublicDaily[content.fortuneDate]);
    content.publicDaily.almanac!.yi = ["无"];
    content.publicDaily.almanac!.ji = ["无"];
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
      view: { publicDaily: { almanac: { yi: ["无"], ji: ["无"], yiText: "无", jiText: "无" } } },
    });
  });

  it.each([
    "缺失",
    "空对象",
    "非法喜神方位",
    "非法财神方位",
    "宜为空",
    "忌为空",
    "重复事项",
    "事项纯空白",
    "事项过长",
    "事项过多",
    "无标记混用",
    "未知版本",
  ])("黄历%s时只隐藏黄历，保留总览与十二生肖解读", async (problem) => {
    const content = dailyContentFixture("2026-08-09");
    content.publicDaily = structuredClone(designPreviewPublicDaily[content.fortuneDate]);
    const almanac = content.publicDaily.almanac!;
    switch (problem) {
      case "缺失":
        delete content.publicDaily.almanac;
        break;
      case "空对象":
        Object.assign(content.publicDaily, { almanac: {} });
        break;
      case "非法喜神方位":
        Object.assign(almanac, { xiDirection: "旁边" });
        break;
      case "非法财神方位":
        Object.assign(almanac, { caiDirection: "旁边" });
        break;
      case "宜为空":
        almanac.yi = [];
        break;
      case "忌为空":
        almanac.ji = [];
        break;
      case "重复事项":
        almanac.yi = ["嫁娶", "嫁娶"];
        break;
      case "事项纯空白":
        almanac.ji = ["  "];
        break;
      case "事项过长":
        almanac.yi = ["甲".repeat(17)];
        break;
      case "事项过多":
        almanac.yi = Array.from({ length: 41 }, (_, index) => `事项${index}`);
        break;
      case "无标记混用":
        almanac.ji = ["无", "安床"];
        break;
      case "未知版本":
        Object.assign(almanac, { algorithmVersion: "unknown" });
        break;
    }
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
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.view.publicDaily?.almanac).toBeNull();
    expect(result.view.publicDaily?.numbers.values).toEqual([26, 40, 43]);
    expect(result.view.publicDaily?.zodiacReadings?.items).toHaveLength(12);
  });

  it("读取十二生肖原文并映射本地图案、安全定位点与推荐标识", async () => {
    const content = dailyContentFixture("2026-08-09");
    content.publicDaily = structuredClone(designPreviewPublicDaily[content.fortuneDate]);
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
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const items = result.view.publicDaily?.zodiacReadings?.items;
    expect(items).toHaveLength(12);
    expect(items?.[0]).toMatchObject({
      name: "鼠",
      iconPath: "/assets/zodiac/rat.png",
      anchorId: "zodiac-reading-rat",
      recommended: false,
      summary: content.publicDaily.zodiacReadings?.items[0]?.summary,
    });
    expect(items?.filter((item) => item.recommended).map((item) => item.name)).toEqual([
      "羊",
      "狗",
      "猪",
    ]);
  });

  it.each([
    "不满十二项",
    "重复生肖",
    "图标不匹配",
    "空文字",
    "超长标题",
    "超长解读",
    "超长行动",
    "超长提醒",
    "未知版本",
  ])("十二生肖%s时只隐藏解读，保留有效公共总览且不补样例", async (problem) => {
    const content = dailyContentFixture("2026-08-09");
    content.publicDaily = structuredClone(designPreviewPublicDaily[content.fortuneDate]);
    const readings = content.publicDaily.zodiacReadings!;
    const first = readings.items[0]!;
    switch (problem) {
      case "不满十二项":
        readings.items.pop();
        break;
      case "重复生肖":
        readings.items[1] = { ...first };
        break;
      case "图标不匹配":
        first.iconKey = "zodiac-牛";
        break;
      case "空文字":
        first.summary = "  ";
        break;
      case "超长标题":
        first.headline = "甲".repeat(33);
        break;
      case "超长解读":
        first.summary = "甲".repeat(241);
        break;
      case "超长行动":
        first.action = "甲".repeat(121);
        break;
      case "超长提醒":
        first.reminder = "甲".repeat(121);
        break;
      case "未知版本":
        Object.assign(readings, { algorithmVersion: "unknown" });
        break;
    }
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
      view: { publicDaily: { numbers: { values: [26, 40, 43] }, zodiacReadings: null } },
    });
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
