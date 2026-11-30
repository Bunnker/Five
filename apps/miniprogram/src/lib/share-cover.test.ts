import { afterEach, describe, expect, it, vi } from "vitest";
import { dailyContentFixture } from "../../../web/src/test-fixtures/daily-content";
import { loadContent } from "./content";
vi.mock("../config", () => ({ apiOrigin: "https://api.five.test" }));
import { ShareCoverSession, downloadPosterImage, friendShare, timelineShare } from "./share-cover";

async function view(date = "2026-09-24", version = "version/1") {
  const content = dailyContentFixture();
  content.fortuneDate = date;
  content.versions.contentVersion = version;
  const result = await loadContent(
    { fortuneDate: date },
    async () => ({
      status: 200,
      data: {
        content,
        requestedFortuneDate: date,
        resolution: { versionChanged: false, servedContentVersion: version },
      },
      headers: { "Cache-Control": "public, max-age=0, s-maxage=60, must-revalidate" },
      elapsedMs: 0,
    }),
    "https://api.five.test",
  );
  if (!result.ok) throw new Error(result.message);
  return result.view;
}
afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});
describe("native share cover readiness", () => {
  it("does not leave a stalled poster download running or decode its late response", async () => {
    vi.useFakeTimers();
    let success!: (result: { statusCode: number; tempFilePath: string }) => void;
    const abort = vi.fn();
    const imageInfo = vi.fn();
    vi.stubGlobal("wx", {
      downloadFile: (options: { success: typeof success }) => {
        success = options.success;
        return { abort };
      },
      getImageInfo: imageInfo,
    });
    const pending = downloadPosterImage("https://api.five.test/poster.png");
    await vi.advanceTimersByTimeAsync(50_000);
    expect(await pending).toBe("");
    expect(abort).toHaveBeenCalledTimes(1);
    success({ statusCode: 200, tempFilePath: "late.png" });
    expect(imageInfo).not.toHaveBeenCalled();
  });

  it("bounds a missing decoder callback and rejects non-image HTTP responses immediately", async () => {
    vi.useFakeTimers();
    const imageInfo = vi.fn();
    const download = vi.fn((options: { success: (result: unknown) => void }) => {
      options.success({ statusCode: 200, tempFilePath: "poster.png" });
    });
    vi.stubGlobal("wx", { downloadFile: download, getImageInfo: imageInfo });
    const pending = downloadPosterImage("https://api.five.test/poster.png");
    await vi.advanceTimersByTimeAsync(10_000);
    expect(await pending).toBe("");
    imageInfo.mockClear();
    download.mockImplementationOnce((options) => {
      options.success({ statusCode: 404, tempFilePath: "error.json" });
    });
    expect(await downloadPosterImage("https://api.five.test/missing.png")).toBe("");
    expect(imageInfo).not.toHaveBeenCalled();
  });

  it("separates fortune from outfit covers and preserves the fortune landing type", async () => {
    const pending: Array<(path: string) => void> = [];
    const load = vi.fn(() => new Promise<string>((resolve) => pending.push(resolve)));
    const covers = new ShareCoverSession(load);
    const current = { ...(await view()), audience: "men" as const };
    covers.prepare(current);
    covers.prepare(current, "fortune");
    expect(load.mock.calls[0]![0]).toContain("audience=men");
    expect(load.mock.calls[2]![0]).toContain("?kind=fortune");
    expect(load.mock.calls[2]![0]).not.toContain("audience");
    pending[0]!("old-outfit.png");
    await Promise.resolve();
    expect(covers.image(current, "friend", "fortune")).not.toBe("old-outfit.png");
    pending[2]!("fortune.png");
    await Promise.resolve();
    const share = friendShare(current, covers, "look-1", "fortune");
    expect(share.imageUrl).toBe("fortune.png");
    expect(share.title).toContain("每日运势");
    expect(share.path).toContain("/pages/today/index?");
    expect(share.path).toContain("kind=fortune&homeSection=fortune");
    expect(share.path).not.toMatch(/lookId|audience/);
    expect(timelineShare(current, covers, undefined, "fortune").query).toContain("kind=fortune");
  });
  it("isolates same-day channel downloads and rejects the previous channel's late cover", async () => {
    const pending: Array<(path: string) => void> = [];
    const load = vi.fn(() => new Promise<string>((resolve) => pending.push(resolve)));
    const covers = new ShareCoverSession(load);
    const base = await view();
    const women = { ...base, audience: "women" as const };
    const men = { ...base, audience: "men" as const };
    covers.prepare(women);
    covers.prepare(men);
    expect(load.mock.calls[0]![0]).toContain("audience=women");
    expect(load.mock.calls[2]![0]).toContain("audience=men");
    pending[0]!("old-women.png");
    await Promise.resolve();
    expect(covers.image(men, "friend")).toBe("/assets/share-brand-friend.png");
    pending[2]!("men.png");
    await Promise.resolve();
    expect(covers.image(men, "friend")).toBe("men.png");
  });
  it("materializes package fallback as a native file accepted by the share sheet", async () => {
    const files = new Set<string>();
    const copyFileSync = vi.fn((_source: string, destination: string) => files.add(destination));
    vi.stubGlobal("wx", {
      env: { USER_DATA_PATH: "wxfile://usr" },
      getFileSystemManager: () => ({
        accessSync: (path: string) => {
          if (!files.has(path)) throw new Error("missing");
        },
        copyFileSync,
      }),
    });
    const share = friendShare(await view());
    expect(share.imageUrl).toBe("wxfile://usr/five-share-brand-friend-v4.png");
    expect(copyFileSync).toHaveBeenCalledWith("assets/share-brand-friend.png", share.imageUrl);
    friendShare(await view());
    expect(copyFileSync).toHaveBeenCalledTimes(1);
    expect(timelineShare(null).imageUrl).toBe("wxfile://usr/five-share-brand-timeline-v4.png");
  });
  it("keeps an explicit answer-free fallback when local storage fails", () => {
    vi.stubGlobal("wx", {
      getFileSystemManager: () => {
        throw new Error("storage unavailable");
      },
    });
    expect(friendShare(null).imageUrl).toBe("/assets/share-brand-friend.png");
    expect(timelineShare(null).imageUrl).toBe("/assets/share-brand-timeline.png");
  });
  it("binds the selected date, version and look to friend path and Moments query", async () => {
    const v = await view();
    const covers = new ShareCoverSession(
      async (url) => `tmp/${url.endsWith("friend") ? "friend" : "timeline"}.png`,
    );
    covers.prepare(v);
    await Promise.resolve();
    const friend = friendShare(v, covers, "look-2");
    expect(friend.path).toBe(
      "/pages/look/index?fortuneDate=2026-09-24&expectedContentVersion=version%2F1&lookId=look-2",
    );
    expect(friend.imageUrl).toBe("tmp/friend.png");
    expect(friend.title).toContain("2026年9月24日");
    expect(timelineShare(v, covers, "look-2")).toMatchObject({
      query: friend.path.split("?")[1],
      imageUrl: "tmp/timeline.png",
    });
  });
  it("discards late old-day images; version changes and unreadable states use a neutral cover", async () => {
    const pending: Array<(path: string) => void> = [];
    const covers = new ShareCoverSession(() => new Promise((resolve) => pending.push(resolve)));
    const a = await view(),
      b = await view("2026-09-25");
    covers.prepare(a);
    covers.prepare(b);
    pending[0]!("tmp/old.png");
    pending[1]!("tmp/old-square.png");
    await Promise.resolve();
    expect(friendShare(b, covers).imageUrl).toBe("/assets/share-brand-friend.png");
    pending[2]!("tmp/new.png");
    await Promise.resolve();
    expect(friendShare(b, covers).imageUrl).toBe("tmp/new.png");
    const newer = { ...b, version: "new" };
    expect(friendShare(newer, covers).imageUrl).toBe("/assets/share-brand-friend.png");
    covers.prepare(null);
    expect(friendShare(null, covers)).toMatchObject({
      path: "/pages/today/index",
      imageUrl: "/assets/share-brand-friend.png",
    });
    expect(timelineShare(null, covers).query).toBe("");
  });
  it("retries an initially missing cover after the background worker has time to finish", async () => {
    vi.useFakeTimers();
    const v = await view();
    const load = vi.fn().mockResolvedValue("");
    const covers = new ShareCoverSession(load);
    covers.prepare(v);
    await vi.advanceTimersByTimeAsync(0);
    covers.prepare(v);
    expect(load).toHaveBeenCalledTimes(2);
    load.mockResolvedValue("tmp/ready.png");
    await vi.advanceTimersByTimeAsync(30_000);
    covers.prepare(v);
    await vi.advanceTimersByTimeAsync(0);
    expect(friendShare(v, covers).imageUrl).toBe("tmp/ready.png");
  });

  it("uses bundled images on network failure, missing native callbacks and invalid downloaded files", async () => {
    vi.useFakeTimers();
    const v = await view();
    const rejected = new ShareCoverSession(async () => {
      throw new Error("offline");
    });
    rejected.prepare(v);
    await Promise.resolve();
    expect(friendShare(v, rejected).imageUrl).toBe("/assets/share-brand-friend.png");
    vi.stubGlobal("wx", { downloadFile: vi.fn() });
    const stalled = new ShareCoverSession();
    stalled.prepare(v);
    await vi.advanceTimersByTimeAsync(9000);
    expect(friendShare(v, stalled).imageUrl).toBe("/assets/share-brand-friend.png");
    vi.stubGlobal("wx", {
      downloadFile: (options: { success: (result: unknown) => void }) =>
        options.success({ statusCode: 200, tempFilePath: "bad.png" }),
      getImageInfo: (options: { fail: () => void }) => options.fail(),
    });
    const corrupt = new ShareCoverSession();
    corrupt.prepare(v);
    await Promise.resolve();
    expect(friendShare(v, corrupt).imageUrl).toBe("/assets/share-brand-friend.png");
  });
});
