import "reflect-metadata";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Module } from "@nestjs/common";
import { NestFactory } from "@nestjs/core";
import { FastifyAdapter, type NestFastifyApplication } from "@nestjs/platform-fastify";
import sharp from "sharp";
import { afterEach, describe, expect, it, vi } from "vitest";
import { LocalPosterAssetStore } from "../poster/poster-asset.store";
import { DemoPublishedContentReader } from "../today/demo-published-content.reader";
import { DailyContentService } from "../today/daily-content.service";
import { ActivePublishedDailyContentResolutionReader } from "../today/daily-content-resolution.reader";
import { RequestContextResolver } from "../request-context/request-context-resolver";
import { PublicContentContextResolver } from "../public-content/public-content-context-resolver";
import { TodayCachePolicy } from "../today/today-cache-policy";
import { ShareCoverService } from "./share-cover.service";
import { ShareCoverWorker } from "./share-cover.worker";
import { ShareCoverController } from "./share-cover.controller";
import { ShareCoverRenderer, shareCoverKey, shareCoverSvg } from "./share-cover-renderer";
import { miniPosterKey, posterScene } from "./mini-program-code";
import { MiniProgramPosterController } from "./mini-program-poster.controller";
import { installPublicAccessGate } from "../http/public-access-gate";

const demo = new DemoPublishedContentReader();
let app: NestFastifyApplication | undefined;
let directory: string | undefined;
afterEach(async () => {
  await app?.close();
  app = undefined;
  if (directory) await rm(directory, { recursive: true, force: true });
  directory = undefined;
});

async function fixture(scope?: string) {
  const content = (await demo.findActiveByFortuneDate("2026-09-24"))!;
  let active: typeof content | null = content;
  let instant = "2026-09-24T13:00:00+08:00";
  const reader = new DailyContentService(
    new RequestContextResolver({ now: () => new Date(instant) }),
    new PublicContentContextResolver(),
    new ActivePublishedDailyContentResolutionReader({
      findActiveByFortuneDate: async (date) => (active?.fortuneDate === date ? active : null),
    }),
    new TodayCachePolicy(),
  );
  directory = await mkdtemp(join(tmpdir(), "five-share-covers-"));
  const store = new LocalPosterAssetStore(directory);
  const service = new ShareCoverService(reader, store, scope);
  return {
    content,
    store,
    service,
    setActive: (value: typeof active) => {
      active = value;
    },
    setTime: (at: string) => {
      instant = at;
    },
  };
}

describe("approved B share cover delivery", () => {
  it("does not use a legacy women's file or content when the men's channel has no safe look", async () => {
    const { content, service, setActive } = await fixture("channel-empty");
    const women = structuredClone(content);
    women.looks = women.looks.map((look) => ({
      ...look,
      audience: { code: "adult_women", label: "成年女性" },
    }));
    setActive(women);
    expect(
      await service.content(content.fortuneDate, content.versions.contentVersion, "men"),
    ).toBeNull();
    expect(
      await service.read(content.fortuneDate, content.versions.contentVersion, "friend", "men"),
    ).toBeNull();
    expect(
      await service.poster(content.fortuneDate, content.versions.contentVersion, "men"),
    ).toBeNull();
    expect(
      await service.landing(
        posterScene(content.fortuneDate, content.versions.contentVersion, "men"),
      ),
    ).toBeNull();
    expect(
      await service.content(content.fortuneDate, content.versions.contentVersion, "women"),
    ).not.toBeNull();
  });
  it("pre-generates both formats, serves real PNG, and rejects stale/closed/unavailable content", async () => {
    const { content, store, service, setTime, setActive } = await fixture();
    const candidate = { date: content.fortuneDate, version: content.versions.contentVersion };
    const renderer = new ShareCoverRenderer();
    const render = vi.spyOn(renderer, "render");
    const worker = new ShareCoverWorker(async () => [candidate], service, store, renderer);
    @Module({
      controllers: [ShareCoverController],
      providers: [{ provide: ShareCoverService, useValue: service }],
    })
    class TestModule {}
    app = await NestFactory.create<NestFastifyApplication>(TestModule, new FastifyAdapter(), {
      logger: false,
    });
    let enabled = true;
    installPublicAccessGate(app.getHttpAdapter().getInstance(), {
      getPublicAccessControl: async () => ({ publiclyEnabled: enabled }),
    });
    await app.init();
    const endpoint = `/api/v1/share-covers/${candidate.date}/${candidate.version}/friend`;
    expect((await app.inject({ url: endpoint })).statusCode).toBe(404);
    expect(render).not.toHaveBeenCalled();
    expect(await worker.runOne()).toEqual({ generated: 2, failed: 0 });
    expect(await worker.runOne()).toEqual({ generated: 0, failed: 0 });
    const response = await app.inject({
      url: endpoint,
      headers: { "x-request-id": "share-cover-check" },
    });
    expect(response.statusCode).toBe(200);
    expect(response.headers["cache-control"]).toBe("no-store");
    expect(response.headers["x-request-id"]).toBe("share-cover-check");
    expect(await sharp(response.rawPayload).metadata()).toMatchObject({
      width: 1000,
      height: 800,
      format: "png",
    });
    expect(response.rawPayload.length).toBeLessThan(200 * 1024);
    enabled = false;
    expect((await app.inject({ url: endpoint })).statusCode).toBe(503);
    enabled = true;
    setTime("2026-08-24T11:59:59+08:00");
    expect((await app.inject({ url: endpoint })).statusCode).toBe(404);
    setTime("2026-08-25T00:00:00+08:00");
    expect((await app.inject({ url: endpoint })).statusCode).toBe(200);
    setTime("2027-01-01T13:00:00+08:00");
    expect((await app.inject({ url: endpoint })).statusCode).toBe(404);
    setTime("2026-09-24T13:00:00+08:00");
    setActive({ ...content, versions: { ...content.versions, contentVersion: "replacement" } });
    expect((await app.inject({ url: endpoint })).statusCode).toBe(404);
    setActive(null);
    expect((await app.inject({ url: endpoint })).statusCode).toBe(404);
    for (const bad of ["2026-02-30/v1/friend", "2026-09-24/v1/svg", "2026-09-24/%20/friend"])
      expect((await app.inject({ url: `/api/v1/share-covers/${bad}` })).statusCode).toBe(404);
    setActive(content);
    vi.spyOn(store, "read").mockRejectedValue(new Error("private storage failure"));
    const failed = await app.inject({ url: endpoint });
    expect(failed.statusCode).toBe(503);
    expect(failed.body).not.toContain("private storage");
    expect(render).toHaveBeenCalledTimes(2); // HTTP never invokes generation.
  });

  it("does not deliver a file if withdrawal happens during storage download", async () => {
    const { content, store, service, setActive } = await fixture();
    vi.spyOn(store, "read").mockImplementation(async () => {
      setActive(null);
      return Buffer.from("png");
    });
    expect(
      await service.read(content.fortuneDate, content.versions.contentVersion, "friend"),
    ).toBeNull();
  });

  it("retries deterministic outputs and removes replaced versions without touching another namespace", async () => {
    const { content, store, service, setActive } = await fixture();
    const candidates = [{ date: content.fortuneDate, version: content.versions.contentVersion }];
    const renderer = new ShareCoverRenderer();
    vi.spyOn(renderer, "render").mockRejectedValueOnce(new Error("render unavailable"));
    const worker = new ShareCoverWorker(async () => candidates, service, store, renderer);
    expect(await worker.runOne()).toEqual({ generated: 0, failed: 1 });
    expect(await worker.runOne()).toEqual({ generated: 2, failed: 0 });
    const oldKey = shareCoverKey(candidates[0]!.date, candidates[0]!.version, "friend");
    candidates[0]!.version = "new";
    setActive({ ...content, versions: { ...content.versions, contentVersion: "new" } });
    expect(await worker.runOne()).toEqual({ generated: 2, failed: 0 });
    expect(await store.read(oldKey)).toBeNull();
    expect(await store.listKeys()).toHaveLength(2);
  });

  it("does not starve later days when several earlier renders repeatedly fail", async () => {
    const { content, store } = await fixture();
    const candidates = ["a", "b", "c", "d"].map((version) => ({
      date: content.fortuneDate,
      version,
    }));
    const service = new ShareCoverService(
      {
        read: async ({ fortuneDate, expectedContentVersion }) => ({
          kind: "ready",
          contentVersion: expectedContentVersion!,
          cacheControl: "no-store",
          etag: "test",
          body: {
            requestedFortuneDate: fortuneDate,
            resolution: {
              expectedContentVersion,
              servedContentVersion: expectedContentVersion!,
              reason: "current",
              versionChanged: false,
            },
            content: {
              ...content,
              versions: { ...content.versions, contentVersion: expectedContentVersion! },
            },
          },
        }),
      },
      store,
    );
    const renderer = new ShareCoverRenderer();
    vi.spyOn(renderer, "render").mockImplementation(async (c) => {
      if (c?.versions.contentVersion !== "d") throw new Error("Unsupported older content");
      return Buffer.from("derived");
    });
    const worker = new ShareCoverWorker(async () => candidates, service, store, renderer);
    expect(await worker.runOne()).toEqual({ generated: 0, failed: 3 });
    expect((await worker.runOne()).generated).toBe(2);
  });

  it("renders all five elements, long dates and both ratios with embedded paths instead of system fonts", async () => {
    const elements = new Set<string>();
    const renderer = new ShareCoverRenderer();
    for (const date of [
      "2026-12-20",
      "2026-12-21",
      "2026-12-22",
      "2026-12-23",
      "2026-12-24",
      "2026-12-25",
      "2026-12-26",
      "2026-12-27",
      "2026-12-28",
      "2026-12-31",
    ]) {
      const c = (await demo.findActiveByFortuneDate(date))!;
      elements.add(c.calendar.dayElement);
      for (const format of ["friend", "timeline"] as const) {
        expect(shareCoverSvg(c, format)).not.toMatch(
          /<text|font-family|https?:\/\/[^" ]+\.(jpg|png)/,
        );
        const b = await renderer.render(c, format);
        expect(b.length).toBeLessThan(200 * 1024);
        expect(await sharp(b).metadata()).toMatchObject({
          width: 1000,
          height: format === "friend" ? 800 : 1000,
        });
      }
    }
    expect(elements.size).toBe(5);
  }, 15000);
});

describe("小程序海报生成与回流", () => {
  it("HTTP不生码；后台失败重试后提供PNG，旧码读新版本，撤回和紧急停止拒绝", async () => {
    const { content, service, store, setActive } = await fixture("test-scope");
    const candidate = { date: content.fortuneDate, version: content.versions.contentVersion };
    const provider = {
      scope: "test-scope",
      generate: vi
        .fn()
        .mockRejectedValueOnce(new Error("upstream unavailable"))
        .mockResolvedValue(
          await sharp({ create: { width: 430, height: 430, channels: 3, background: "white" } })
            .png()
            .toBuffer(),
        ),
    };
    const renderer = new ShareCoverRenderer();
    const worker = new ShareCoverWorker(
      async () => [candidate],
      service,
      store,
      renderer,
      provider,
    );
    @Module({
      controllers: [MiniProgramPosterController],
      providers: [{ provide: ShareCoverService, useValue: service }],
    })
    class TestModule {}
    app = await NestFactory.create<NestFastifyApplication>(TestModule, new FastifyAdapter(), {
      logger: false,
    });
    let enabled = true;
    installPublicAccessGate(app.getHttpAdapter().getInstance(), {
      getPublicAccessControl: async () => ({ publiclyEnabled: enabled }),
    });
    await app.init();
    const endpoint = `/api/v1/mini-program-posters/${candidate.date}/${candidate.version}`;
    const landing = `/api/v1/mini-program-poster-entries/${posterScene(candidate.date, candidate.version)}`;
    expect((await app.inject({ url: endpoint })).statusCode).toBe(404);
    expect(provider.generate).not.toHaveBeenCalled();
    expect(await worker.runOne()).toEqual({ generated: 2, failed: 1 });
    expect(await worker.runOne()).toEqual({ generated: 1, failed: 0 });
    expect(await worker.runOne()).toEqual({ generated: 0, failed: 0 });
    const response = await app.inject({ url: endpoint });
    expect(response.statusCode).toBe(200);
    expect(await sharp(response.rawPayload).metadata()).toMatchObject({ width: 960, height: 1280 });
    expect(response.headers["cache-control"]).toBe("no-store");
    expect((await app.inject({ url: landing })).json()).toMatchObject({
      sourceVersionMatches: true,
    });
    enabled = false;
    expect((await app.inject({ url: endpoint })).statusCode).toBe(503);
    expect((await app.inject({ url: landing })).statusCode).toBe(503);
    enabled = true;
    setActive({ ...content, versions: { ...content.versions, contentVersion: "replacement" } });
    expect((await app.inject({ url: endpoint })).statusCode).toBe(404);
    expect((await app.inject({ url: landing })).json()).toMatchObject({
      sourceVersionMatches: false,
      content: { versions: { contentVersion: "replacement" } },
    });
    setActive(null);
    expect((await app.inject({ url: landing })).statusCode).toBe(404);
    expect((await app.inject({ url: "/api/v1/mini-program-poster-entries/bad" })).statusCode).toBe(
      404,
    );
    setActive(content);
    vi.spyOn(store, "read").mockImplementation(async () => {
      setActive(null);
      return Buffer.from("old-png");
    });
    expect(await service.poster(candidate.date, candidate.version)).toBeNull();
  });
  it("码缓存允许绘制失败后重试，撤回发生在生码过程中不写入海报", async () => {
    const { content, service, store, setActive } = await fixture("scope");
    const candidate = { date: content.fortuneDate, version: content.versions.contentVersion };
    const provider = {
      scope: "scope",
      generate: vi.fn().mockResolvedValue(
        await sharp({ create: { width: 430, height: 430, channels: 3, background: "white" } })
          .png()
          .toBuffer(),
      ),
    };
    const renderer = new ShareCoverRenderer();
    vi.spyOn(renderer, "renderPoster").mockRejectedValueOnce(new Error("render failed"));
    const worker = new ShareCoverWorker(
      async () => [candidate],
      service,
      store,
      renderer,
      provider,
    );
    expect((await worker.runOne()).failed).toBe(1);
    expect((await worker.runOne()).generated).toBe(1);
    expect(provider.generate).toHaveBeenCalledTimes(1);
    await store.delete(miniPosterKey(candidate.date, candidate.version, provider.scope));
    vi.spyOn(renderer, "renderPoster").mockImplementationOnce(async () => {
      setActive(null);
      return Buffer.from("unsafe");
    });
    expect((await worker.runOne()).generated).toBe(0);
    expect(await service.poster(candidate.date, candidate.version)).toBeNull();
  });
  it("外部图完全不依赖推荐色、五档或搭配答案", async () => {
    const { content } = await fixture();
    const noAnswers = { ...content, tiers: [], looks: [], outfitFormulas: [] };
    for (const format of ["friend", "timeline"] as const)
      expect(shareCoverSvg(content, format)).toEqual(shareCoverSvg(noAnswers, format));
  });
});
