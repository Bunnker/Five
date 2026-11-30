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
import {
  DEFAULT_OUTFIT_AUDIENCE,
  isOutfitAudience,
  OUTFIT_AUDIENCE_LABELS,
  type OutfitAudience,
} from "./outfit-preference";

function matchesAudience(look: ContentView["looks"][number], audience: OutfitAudience): boolean {
  return (
    look.audience.code === "adult_unisex" ||
    look.audience.code === "adult_general" ||
    look.audience.code === (audience === "women" ? "adult_women" : "adult_men")
  );
}

function unavailableMessage(audience: OutfitAudience) {
  return `当前日期暂无符合${OUTFIT_AUDIENCE_LABELS[audience]}频道的穿搭。`;
}

/** Keep the outfit list and formulas within the requested channel. */
export function selectAudience(view: ContentView, audience: OutfitAudience): ContentView {
  const looks = view.looks.filter((look) => matchesAudience(look, audience));
  const ids = new Set(looks.map((look) => look.lookId));
  const formulas = view.formulas.flatMap((formula) => {
    const lookIds = formula.lookIds.filter((id) => ids.has(id));
    return lookIds.length ? [{ ...formula, lookIds }] : [];
  });
  return {
    ...view,
    audience,
    looks,
    formulas,
    selectedLook: view.selectedLook && ids.has(view.selectedLook.lookId) ? view.selectedLook : null,
    notice: [view.notice, looks.length ? "" : unavailableMessage(audience)]
      .filter(Boolean)
      .join(" "),
  };
}

/** Date and color content remain public; preference selection comes from the same service as admin preview. */
export async function loadPersonalizedContent(
  entry: Entry,
  transport: Transport,
  origin: string,
  diagnostics = false,
): Promise<LoadResult> {
  const read = (audience?: OutfitAudience) =>
    loadContent(
      audience === undefined ? entry : { ...entry, audience },
      transport,
      origin,
      diagnostics,
    );
  if (entry.lookId) return read();
  if (entry.kind === "fortune" || entry.posterScene) {
    const resolved = await read();
    if (!resolved.ok) return resolved;
    const audience = resolved.view.audience;
    return {
      ...resolved,
      view: selectAudience(
        resolved.view,
        isOutfitAudience(audience) ? audience : DEFAULT_OUTFIT_AUDIENCE,
      ),
    };
  }
  const defaultAudience = isOutfitAudience(entry.audience)
    ? entry.audience
    : DEFAULT_OUTFIT_AUDIENCE;
  const publicResult = await read(defaultAudience);
  const base = publicResult.ok
    ? { ...publicResult, view: selectAudience(publicResult.view, defaultAudience) }
    : publicResult;
  if (entry.audience !== undefined || isTimelineSinglePage()) {
    if (base.ok || defaultAudience === DEFAULT_OUTFIT_AUDIENCE) return base;
    const colors = await read(DEFAULT_OUTFIT_AUDIENCE);
    return colors.ok
      ? {
          ...colors,
          view: withoutLooks(colors.view, unavailableMessage(defaultAudience), defaultAudience),
        }
      : base;
  }

  const preferenceStarted = Date.now();
  const remaining = () =>
    base.ok ? Math.max(0, base.ttlMs - Math.abs(Date.now() - preferenceStarted)) : 0;
  const preferenceUnavailable = (): LoadResult =>
    base.ok
      ? {
          ...base,
          ttlMs: remaining(),
          view: withoutLooks(base.view, "穿搭偏好暂时无法加载，请稍后刷新。"),
        }
      : base;
  const auth = getWechatAuthSession();
  await auth.restore();
  if (auth.state.phase === "anonymous" || auth.state.phase === "unavailable")
    return base.ok ? { ...base, ttlMs: remaining() } : base;
  if (auth.state.phase !== "authenticated") return preferenceUnavailable();
  const api = new UserAccountApi(auth);
  try {
    // A date can have a readable men's channel before its women's channel is ready.
    const channelSource =
      base.ok || (await api.profile()).profile.preferences.audience !== "men"
        ? base
        : await read("men");
    if (!channelSource.ok) return channelSource;
    const result = await api.recommendations(channelSource.view.date);
    const audience = isOutfitAudience(result.preferences.audience)
      ? result.preferences.audience
      : DEFAULT_OUTFIT_AUDIENCE;
    if (
      result.fortuneDate !== channelSource.view.date ||
      (result.contentVersion !== null && result.contentVersion !== channelSource.view.version)
    )
      return { ok: false, message: "当天穿搭已更新，请重新加载。" };
    const channelBase =
      audience === channelSource.view.audience ? channelSource : await read(audience);
    if (!channelBase.ok || result.contentVersion === null) {
      return {
        ...channelSource,
        ttlMs: base.ok ? remaining() : channelSource.ttlMs,
        view: withoutLooks(channelSource.view, unavailableMessage(audience), audience),
      };
    }
    if (
      channelBase.view.date !== result.fortuneDate ||
      channelBase.view.version !== result.contentVersion
    )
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
      ttlMs: base.ok ? Math.min(channelBase.ttlMs, remaining()) : channelBase.ttlMs,
      view: {
        ...channelBase.view,
        audience,
        looks,
        formulas: channelBase.view.formulas.flatMap((formula) => {
          const lookIds = formula.lookIds.filter((id) => looks.some((look) => look.lookId === id));
          return lookIds.length ? [{ ...formula, lookIds }] : [];
        }),
        selectedLook: looks[0] ?? null,
        notice: [channelBase.view.notice, result.status === "ready" ? "" : result.message]
          .filter(Boolean)
          .join(" "),
      },
    };
  } catch {
    return preferenceUnavailable();
  }
}

function withoutLooks(view: ContentView, message: string, audience?: OutfitAudience): ContentView {
  return {
    ...view,
    audience,
    looks: [],
    formulas: [],
    selectedLook: null,
    notice: [view.notice, message].filter(Boolean).join(" "),
  };
}
