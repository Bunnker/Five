import { describe, expect, it, vi } from "vitest";
import { WechatAuthSession, type WechatAuthResponse } from "./wechat-auth";
import { FavoritesApi, favoritePath } from "./favorites";
const expiresAt = "2026-09-18T00:00:00Z";
function harness() {
  let value: unknown = null;
  const request = vi.fn().mockResolvedValue({
    status: 200,
    data: {
      accessToken: "a".repeat(43),
      tokenType: "Bearer",
      expiresAt,
      user: { id: "internal" },
    },
  });
  const auth = new WechatAuthSession({
    configured: true,
    now: () => Date.parse("2026-09-11T00:00:00Z"),
    login: async () => "code",
    request,
    read: () => value,
    write: (v) => {
      value = v;
    },
    clear: () => {
      value = null;
    },
  });
  return { auth, request, api: new FavoritesApi(auth) };
}
describe("Authenticated favorite access", () => {
  it("accepts optional safe channel metadata and old rows, but rejects unknown channels", async () => {
    const h = harness();
    await h.auth.login();
    const row = {
      fortuneDate: "2026-09-17",
      lookId: "look-men",
      contentVersion: "v1",
      savedAt: "2026-09-17T02:00:00.000Z",
      preview: { title: "男装", imageUrl: "/image", aiLabel: "AI示意" },
    };
    for (const item of [row, { ...row, audience: "men" }, { ...row, audience: "women" }]) {
      const list = { items: [item], total: 1, nextOffset: null };
      h.request.mockResolvedValueOnce({ status: 200, data: list });
      expect(await h.api.list()).toEqual(list);
    }
    h.request.mockResolvedValueOnce({
      status: 200,
      data: { items: [{ ...row, audience: "unknown" }], total: 1, nextOffset: null },
    });
    await expect(h.api.list()).rejects.toThrow("收藏数据暂时不可用");
  });
  it("requires login and does not expose tokens through subscribed page state", async () => {
    const h = harness();
    await expect(h.api.list()).rejects.toThrow("微信登录");
    expect(h.request).not.toHaveBeenCalled();
    await h.auth.login();
    expect(JSON.stringify(h.auth.state)).not.toContain("a".repeat(43));
    h.request.mockResolvedValueOnce({
      status: 200,
      data: { items: [], total: 0, nextOffset: null },
    });
    expect(await h.api.list()).toEqual({ items: [], total: 0, nextOffset: null });
    expect(h.request.mock.lastCall?.[0].accessToken).toHaveLength(43);
  });
  it("discards a private response which arrives after logout", async () => {
    const h = harness();
    await h.auth.login();
    let finish!: (v: WechatAuthResponse) => void;
    h.request.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          finish = resolve;
        }),
    );
    const listing = h.api.list();
    h.request.mockResolvedValueOnce({ status: 204 });
    await h.auth.logout();
    finish({ status: 200, data: { items: [], total: 1, nextOffset: null } });
    await expect(listing).rejects.toThrow("微信登录");
    expect(h.auth.state.phase).toBe("anonymous");
  });
  it("clears a revoked session and rejects malformed data", async () => {
    const h = harness();
    await h.auth.login();
    h.request.mockResolvedValueOnce({
      status: 200,
      data: { items: [{ preview: {} }], total: 1, nextOffset: null },
    });
    await expect(h.api.list()).rejects.toThrow("数据");
    h.request.mockResolvedValueOnce({ status: 401 });
    await expect(h.api.list()).rejects.toThrow("微信登录");
    expect(h.auth.state.phase).toBe("anonymous");
  });
  it("only marks the displayed version as saved, encodes identifiers and uses idempotent writes", async () => {
    const h = harness();
    await h.auth.login();
    h.request.mockResolvedValueOnce({
      status: 200,
      data: { saved: true, contentVersion: "older" },
    });
    expect(await h.api.state("2026-08-09", "a/b", "current")).toBe(false);
    expect(favoritePath("2026-08-09", "a/b")).toContain("a%2Fb");
    h.request.mockResolvedValueOnce({ status: 200 });
    await h.api.save("2026-08-09", "a/b", "current");
    expect(h.request.mock.lastCall?.[0]).toMatchObject({
      method: "PUT",
      data: { contentVersion: "current" },
    });
    h.request.mockResolvedValueOnce({ status: 204 });
    await h.api.remove("2026-08-09", "a/b");
    expect(h.request.mock.lastCall?.[0]).toMatchObject({ method: "DELETE" });
  });
});
