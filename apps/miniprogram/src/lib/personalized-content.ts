import { isTimelineSinglePage } from "./runtime-scene";
import {
  loadContent,
  type ContentView,
  type Entry,
  type Transport,
  type LoadResult,
} from "./content";
import { getWechatAuthSession } from "./wechat-auth-wx";
import { UserAccountApi } from "./user-account";
import type { components } from "@five/api-contract";

type UserAudience = components["schemas"]["UserAudience"];

function matchesAudience(look: ContentView["looks"][number], audience: UserAudience): boolean {
  return (
    audience === "all" ||
    look.audience.code === "adult_unisex" ||
    look.audience.code === "adult_general" ||
    look.audience.code === (audience === "women" ? "adult_women" : "adult_men")
  );
}

/** Apply a temporary channel choice without changing the public date or color result. */
export function selectAudience(view: ContentView, audience: UserAudience): ContentView {
  const looks = view.looks.filter((look) => matchesAudience(look, audience));
  const ids = new Set(looks.map((look) => look.lookId));
  const formulas = view.formulas.filter((formula) => formula.lookIds.some((id) => ids.has(id)));
  const message =
    audience === "all" || looks.length > 0
      ? ""
      : audience === "men"
        ? "当前日期暂无符合男装频道的穿搭，男装素材补齐后会在这里显示。"
        : "当前日期暂无符合女装频道的穿搭。";
  return {
    ...view,
    audience,
    looks,
    formulas,
    selectedLook: view.selectedLook && ids.has(view.selectedLook.lookId) ? view.selectedLook : null,
    notice: [view.notice, message].filter(Boolean).join(" "),
  };
}

/** Date and color content remain public; preference selection comes from the same service as admin preview. */
export async function loadPersonalizedContent(
  entry: Entry,
  transport: Transport,
  origin: string,
  diagnostics = false,
): Promise<LoadResult> {
  const base = await loadContent(entry, transport, origin, diagnostics);
  if (!base.ok || entry.lookId || isTimelineSinglePage()) return base;
  if (entry.audience !== undefined) {
    return {
      ...base,
      view: selectAudience(base.view, entry.audience),
    };
  }
  const preferenceStarted = Date.now();
  const remaining = () => Math.max(0, base.ttlMs - Math.abs(Date.now() - preferenceStarted));
  const auth = getWechatAuthSession();
  await auth.restore();
  if (auth.state.phase !== "authenticated") return { ...base, ttlMs: remaining() };
  try {
    const result = await new UserAccountApi(auth).recommendations(base.view.date);
    if (result.contentVersion !== base.view.version)
      return { ok: false, message: "当天穿搭已更新，请重新加载。" };
    const channelBase =
      result.preferences.audience === "all"
        ? base
        : await loadContent(
            { ...entry, audience: result.preferences.audience },
            transport,
            origin,
            diagnostics,
          );
    if (!channelBase.ok) return channelBase;
    if (channelBase.view.version !== result.contentVersion)
      return { ok: false, message: "当天穿搭已更新，请重新加载。" };
    const selected = result.looks.map((look) =>
      channelBase.view.looks.find(
        (candidate) =>
          candidate.lookId === look.lookId &&
          candidate.coverImage.assetId === look.coverImage.assetId,
      ),
    );
    if (selected.some((look) => !look))
      return { ok: false, message: "穿搭内容已更新，请重新加载。" };
    const looks = selected.filter((look): look is NonNullable<typeof look> => look !== undefined);
    return {
      ...channelBase,
      ttlMs: remaining(),
      view: {
        ...channelBase.view,
        audience: result.preferences.audience,
        looks,
        selectedLook: looks[0] ?? null,
        notice: [channelBase.view.notice, result.status === "ready" ? "" : result.message]
          .filter(Boolean)
          .join(" "),
      },
    };
  } catch {
    return {
      ...base,
      ttlMs: remaining(),
      view: {
        ...base.view,
        looks: [],
        selectedLook: null,
        notice: "穿搭偏好暂时无法加载，请稍后刷新；上方配色仍可参考。",
      },
    };
  }
}
