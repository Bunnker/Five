import { afterEach, beforeEach, describe, it, expect, vi } from "vitest";
import type { components } from "@five/api-contract";
import type { ContentView, LoadResult } from "./content";
const { load, recommend, restore, auth } = vi.hoisted(() => ({
  load: vi.fn(),
  recommend: vi.fn(),
  restore: vi.fn(),
  auth: { state: { phase: "authenticated" } },
}));
vi.mock("./content", () => ({ loadContent: load }));
vi.mock("./wechat-auth-wx", () => ({ getWechatAuthSession: () => ({ ...auth, restore }) }));
vi.mock("./user-account", () => ({
  UserAccountApi: class {
    recommendations = recommend;
  },
}));
import { loadPersonalizedContent, selectAudience } from "./personalized-content";
const look = (id: string): ContentView["looks"][number] =>
  ({
    lookId: id,
    coverImage: { assetId: "asset-" + id },
    audience: { code: "adult_general", label: "通用" },
  }) as ContentView["looks"][number];
const view = {
  date: "2026-09-17",
  version: "version-1",
  looks: [look("a"), look("b"), look("c")],
  selectedLook: look("a"),
  notice: "",
  tiers: [],
  formulas: [],
} as unknown as ContentView;
const base: LoadResult = { ok: true, view, ttlMs: 60000 };
const result: components["schemas"]["UserRecommendation"] = {
  fortuneDate: view.date,
  contentVersion: view.version,
  preferences: { audience: "women", scenes: ["casual"] },
  looks: [view.looks[2]!, view.looks[0]!],
  availableCount: 2,
  targetCount: 3,
  status: "insufficient",
  message: "只有两套符合偏好",
  excluded: [],
};
beforeEach(() => {
  load.mockReset().mockResolvedValue(structuredClone(base));
  recommend.mockReset().mockResolvedValue(structuredClone(result));
  restore.mockReset().mockResolvedValue(undefined);
  auth.state.phase = "authenticated";
});
afterEach(() => vi.unstubAllGlobals());
describe("Personalized content uses the shared server recommendation", () => {
  it("fortune share landing stays public and does not depend on outfit account recommendations", async () => {
    recommend.mockRejectedValue(new Error("unavailable"));
    expect(
      await loadPersonalizedContent(
        { kind: "fortune", fortuneDate: view.date },
        vi.fn(),
        "https://api.test",
      ),
    ).toMatchObject({ ok: true, view: { ...view, audience: "women" } });
    expect(restore).not.toHaveBeenCalled();
    expect(recommend).not.toHaveBeenCalled();
  });
  it("filters a temporary channel choice without changing the public color content", () => {
    const channelView = {
      ...view,
      looks: [
        { ...look("women"), audience: { code: "adult_women", label: "成年女性" } },
        { ...look("men"), audience: { code: "adult_men", label: "成年男性" } },
      ],
      formulas: [
        { formulaId: "women-formula", lookIds: ["women"] },
        { formulaId: "men-formula", lookIds: ["men"] },
      ],
    } as unknown as ContentView;
    const men = selectAudience(channelView, "men");
    expect(men.looks.map((item) => item.lookId)).toEqual(["men"]);
    expect(men.formulas.map((item) => item.formulaId)).toEqual(["men-formula"]);
    expect(men.audience).toBe("men");
    expect(selectAudience(channelView, "women").looks.map((item) => item.lookId)).toEqual([
      "women",
    ]);
  });

  it("reports an honest empty channel instead of substituting another audience", () => {
    const channelView = {
      ...view,
      looks: [{ ...look("women"), audience: { code: "adult_women", label: "成年女性" } }],
      formulas: [],
    } as unknown as ContentView;
    const men = selectAudience(channelView, "men");
    expect(men.looks).toEqual([]);
    expect(men.notice).toContain("暂无符合男装频道");
  });

  it("loads public content in Moments single-page mode without restoring login", async () => {
    vi.stubGlobal("wx", { getLaunchOptionsSync: () => ({ scene: 1154 }) });
    const response = await loadPersonalizedContent({}, vi.fn(), "https://api.test");
    expect(response).toMatchObject({ ok: true, view: { ...view, audience: "women" } });
    expect(restore).not.toHaveBeenCalled();
    expect(recommend).not.toHaveBeenCalled();
  });
  it("uses server order and real covers while retaining the public color content", async () => {
    const response = await loadPersonalizedContent({}, vi.fn(), "https://api.test");
    expect(response.ok).toBe(true);
    if (response.ok) {
      expect(response.view.looks.map((l) => l.lookId)).toEqual(["c", "a"]);
      expect(response.view.notice).toBe(result.message);
      expect(response.view.version).toBe(view.version);
    }
  });
  it("reloads the selected server audience before applying account recommendations", async () => {
    const menView = {
      ...view,
      audience: "men",
      looks: [look("men-a"), look("men-b"), look("men-c")],
    } as unknown as ContentView;
    const menResult = {
      ...result,
      preferences: { audience: "men", scenes: [] },
      looks: [menView.looks[1]!, menView.looks[0]!],
    } as components["schemas"]["UserRecommendation"];
    load.mockResolvedValueOnce(structuredClone(base)).mockResolvedValueOnce({
      ok: true,
      view: menView,
      ttlMs: 60000,
    });
    recommend.mockResolvedValue(menResult);
    const response = await loadPersonalizedContent({}, vi.fn(), "https://api.test");
    expect(response.ok).toBe(true);
    expect(load).toHaveBeenNthCalledWith(
      2,
      { audience: "men" },
      expect.anything(),
      "https://api.test",
      false,
    );
    if (response.ok)
      expect(response.view.looks.map((look) => look.lookId)).toEqual(["men-b", "men-a"]);
  });
  it("does not carry a different version or asset into the current public snapshot", async () => {
    recommend.mockResolvedValue({ ...result, contentVersion: "version-2" });
    expect((await loadPersonalizedContent({}, vi.fn(), "https://api.test")).ok).toBe(false);
    recommend.mockResolvedValue({
      ...result,
      looks: [{ ...view.looks[0], coverImage: { assetId: "replaced" } }],
    });
    expect((await loadPersonalizedContent({}, vi.fn(), "https://api.test")).ok).toBe(false);
  });
  it("keeps a man's saved channel and public colors when it has no deliverable looks", async () => {
    recommend.mockResolvedValue({
      ...result,
      preferences: { audience: "men", scenes: [] },
      looks: [],
      availableCount: 0,
    });
    load.mockResolvedValueOnce(structuredClone(base)).mockResolvedValueOnce({
      ok: false,
      message: "内容尚未发布",
    });
    const response = await loadPersonalizedContent({}, vi.fn(), "https://api.test");
    expect(response).toMatchObject({
      ok: true,
      view: { audience: "men", looks: [], formulas: [], tiers: view.tiers },
    });
    if (response.ok) expect(response.view.notice).toContain("暂无符合男装频道");
  });
  it("preserves the outfit channel resolved by a poster link without loading account preferences", async () => {
    load.mockResolvedValue({ ...base, view: { ...view, audience: "men" } });
    expect(
      await loadPersonalizedContent({ posterScene: "20260917.testm" }, vi.fn(), "https://api.test"),
    ).toMatchObject({ ok: true, view: { audience: "men" } });
    expect(recommend).not.toHaveBeenCalled();
  });
  it("keeps anonymous and shared-detail browsing available without requesting account recommendations", async () => {
    auth.state.phase = "anonymous";
    expect(await loadPersonalizedContent({}, vi.fn(), "https://api.test")).toMatchObject({
      ok: true,
      view,
    });
    expect(recommend).not.toHaveBeenCalled();
    auth.state.phase = "authenticated";
    await loadPersonalizedContent({ lookId: "a" }, vi.fn(), "https://api.test");
    expect(recommend).not.toHaveBeenCalled();
  });
  it("removes stale personalized photos when the preference service fails but keeps colors", async () => {
    recommend.mockRejectedValue(new Error("offline"));
    const response = await loadPersonalizedContent({}, vi.fn(), "https://api.test");
    if (!response.ok) throw Error("Color content must remain available");
    expect(response.view.looks).toEqual([]);
    expect(response.view.tiers).toEqual(view.tiers);
    expect(response.view.notice).toContain("偏好暂时无法加载");
  });
});
