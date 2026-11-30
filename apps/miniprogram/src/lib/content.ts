import { representationTtl } from "../../../web/src/lib/public-representation";
export { representationTtl } from "../../../web/src/lib/public-representation";
import type { components } from "@five/api-contract";
import { isPublicColorBasis } from "@five/api-contract/color-basis";
import {
  isPublicDailyAlmanac,
  isPublicDailySummary as isCompletePublicDailySummary,
  isPublicZodiacReadings,
} from "@five/api-contract/public-daily";
import { reviewedColorPalette, isReviewedColorCode } from "../../../web/src/lib/color-palette";

export type DailyContent = components["schemas"]["DailyContent"];
export type ShareContentKind = components["schemas"]["ShareContentKind"];
type TodayResponse = components["schemas"]["TodayResponse"];
type DailyResponse = components["schemas"]["DailyContentResponse"];
export type Entry = {
  kind?: ShareContentKind;
  posterScene?: string;
  fortuneDate?: string;
  expectedContentVersion?: string;
  lookId?: string;
  channelId?: "organic" | "wechat_share";
  /** The outfit channel attached to a date, look, or share entry. */
  audience?: components["schemas"]["UserAudience"];
  /** Internal look navigation keeps its channel until returning to the home feed. */
  followAccountAudience?: boolean;
};
export type HttpResponse = {
  status: number;
  data: unknown;
  headers: Record<string, string | number>;
  elapsedMs: number;
};
export type Transport = (path: string) => Promise<HttpResponse>;
export type Color = { colorCode: string; name: string; value: string; isLight: boolean };
export type TierView = DailyContent["tiers"][number] & {
  colors: Color[];
  number: string;
  actionable: boolean;
};
export type LookView = DailyContent["looks"][number] & {
  colors: Color[];
  imageUrl: string;
  thumbnailUrl?: string;
};
type PublicDaily = NonNullable<DailyContent["publicDaily"]>;
type AlmanacView = NonNullable<PublicDaily["almanac"]> & {
  yiText: string;
  jiText: string;
};
type ZodiacReadings = NonNullable<PublicDaily["zodiacReadings"]>;
type ZodiacReadingsView = Omit<ZodiacReadings, "items"> & {
  items: Array<
    ZodiacReadings["items"][number] & {
      iconPath: string;
      anchorId: string;
      recommended: boolean;
    }
  >;
};
type PublicDailyView = Omit<PublicDaily, "zodiacs" | "zodiacReadings" | "almanac"> & {
  zodiacs: Omit<PublicDaily["zodiacs"], "items"> & {
    items: Array<PublicDaily["zodiacs"]["items"][number] & { iconPath: string }>;
  };
  zodiacReadings: ZodiacReadingsView | null;
  almanac: AlmanacView | null;
};

const ZODIAC_ICON_PATHS: Readonly<Record<string, string>> = {
  "zodiac-鼠": "/assets/zodiac/rat.png",
  "zodiac-牛": "/assets/zodiac/ox.png",
  "zodiac-龙": "/assets/zodiac/dragon.png",
  "zodiac-蛇": "/assets/zodiac/snake.png",
  "zodiac-羊": "/assets/zodiac/goat.png",
  "zodiac-猴": "/assets/zodiac/monkey.png",
  "zodiac-鸡": "/assets/zodiac/rooster.png",
  "zodiac-狗": "/assets/zodiac/dog.png",
  "zodiac-猪": "/assets/zodiac/pig.png",
  "zodiac-兔": "/assets/zodiac/rabbit.png",
  "zodiac-虎": "/assets/zodiac/tiger.png",
  "zodiac-马": "/assets/zodiac/horse.png",
};
export type ContentView = {
  date: string;
  civilDate?: string;
  dateLabel: string;
  version: string;
  calendar: DailyContent["calendar"];
  colorBasis?: DailyContent["colorBasis"];
  publicDaily?: PublicDailyView | null;
  contextLabel: string;
  notice: string;
  tiers: TierView[];
  looks: LookView[];
  selectedLook: LookView | null;
  balanceSuggestion: DailyContent["balanceSuggestion"];
  formulas: Array<
    Omit<DailyContent["outfitFormulas"][number], "slots"> & {
      slots: Array<
        DailyContent["outfitFormulas"][number]["slots"][number] & { colorNames: string }
      >;
    }
  >;
  basis: DailyContent["basis"];
  /** The audience currently used to order/filter the visible looks. */
  audience?: components["schemas"]["UserAudience"];
};
export type LoadResult =
  { ok: true; view: ContentView; ttlMs: number } | { ok: false; message: string };
const RETRY_DELAY_MS = 15_000;

function record(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

export function normalizeEntry(options: Record<string, string | undefined>): Entry | null {
  const kind = options.kind;
  if (kind !== undefined && kind !== "outfit" && kind !== "fortune") return null;
  const audience = options.audience;
  if (audience !== undefined && audience !== "all" && audience !== "women" && audience !== "men") {
    return null;
  }
  if (options.scene !== undefined) {
    try {
      const scene = decodeURIComponent(options.scene);
      if (!/^[0-9]{8}\.[a-f0-9]{20}[wmf]?$/.test(scene)) return null;
      const sceneKind = scene.endsWith("f") && scene.length === 30 ? "fortune" : "outfit";
      if (kind !== undefined && kind !== sceneKind) return null;
      return {
        posterScene: scene,
        fortuneDate: `${scene.slice(0, 4)}-${scene.slice(4, 6)}-${scene.slice(6, 8)}`,
        ...(sceneKind === "fortune" ? { kind: sceneKind } : {}),
        ...(audience === undefined || sceneKind === "fortune" ? {} : { audience }),
      };
    } catch {
      return null;
    }
  }
  const fortuneDate = options.fortuneDate;
  const expectedContentVersion = options.expectedContentVersion;
  const lookId = options.lookId;
  if (fortuneDate && !/^\d{4}-\d{2}-\d{2}$/.test(fortuneDate)) return null;
  for (const value of [expectedContentVersion, lookId]) {
    if (
      value &&
      (value.length > 128 ||
        Array.from(value).some((character) => {
          const code = character.charCodeAt(0);
          return code < 32 || code === 127;
        }))
    )
      return null;
  }
  if ((expectedContentVersion || lookId) && !fortuneDate) return null;
  if (kind === "fortune" && lookId) return null;
  return {
    fortuneDate,
    expectedContentVersion,
    lookId,
    ...(kind === undefined ? {} : { kind }),
    ...(audience === undefined ? {} : { audience }),
    ...(options.followAccountAudience === "1" ? { followAccountAudience: true } : {}),
  };
}

export function contentPath(entry: Entry): string {
  if (entry.posterScene)
    return `/api/v1/mini-program-poster-entries/${encodeURIComponent(entry.posterScene)}`;
  if (!entry.fortuneDate)
    return entry.audience === undefined
      ? "/api/v1/today"
      : `/api/v1/today?audience=${encodeURIComponent(entry.audience)}`;
  const query = [`channelId=${encodeURIComponent(entry.channelId ?? "wechat_share")}`];
  if (entry.expectedContentVersion)
    query.push(`expectedContentVersion=${encodeURIComponent(entry.expectedContentVersion)}`);
  if (entry.audience !== undefined) query.push(`audience=${encodeURIComponent(entry.audience)}`);
  return `/api/v1/daily/${encodeURIComponent(entry.fortuneDate)}?${query.join("&")}`;
}

export function sharePath(
  view: ContentView,
  lookId?: string,
  kind: ShareContentKind = "outfit",
): string {
  if (kind === "fortune")
    return `/pages/today/index?fortuneDate=${encodeURIComponent(view.date)}&expectedContentVersion=${encodeURIComponent(view.version)}&kind=fortune&homeSection=fortune`;
  const page = lookId ? "look" : "today";
  const audience = view.audience ? `&audience=${encodeURIComponent(view.audience)}` : "";
  return `/pages/${page}/index?fortuneDate=${encodeURIComponent(view.date)}&expectedContentVersion=${encodeURIComponent(view.version)}${audience}${lookId ? `&lookId=${encodeURIComponent(lookId)}` : ""}`;
}

function imageUrl(url: string, origin: string): string {
  if (url.startsWith("/") && !url.startsWith("//")) return `${origin}${url}`;
  return /^https?:\/\/[^\s]+$/i.test(url) ? url : "";
}

function projectContent(content: DailyContent, origin: string, entry: Entry): ContentView {
  if (
    !content ||
    !/^\d{4}-\d{2}-\d{2}$/.test(content.fortuneDate) ||
    !content.versions.contentVersion ||
    content.tiers.length !== 5 ||
    new Set(content.tiers.map((tier) => tier.rank)).size !== 5
  )
    throw new Error("Invalid content");
  if (entry.fortuneDate && content.fortuneDate !== entry.fortuneDate) throw new Error("Wrong date");
  if (
    content.colorBasis !== undefined &&
    (!isPublicColorBasis(content.colorBasis) ||
      (content.colorBasis.mode === "automatic" &&
        content.colorBasis.element !== content.calendar.dayElement))
  )
    throw new Error("Invalid public color basis");
  const colorMap = new Map<string, Color>();
  const tiers = [...content.tiers]
    .sort((a, b) => a.rank - b.rank)
    .map((tier, index) => {
      if (tier.rank !== index + 1 || !tier.algorithmLabel || !tier.colors.length)
        throw new Error("Invalid tier");
      const colors = tier.colors.map((color) => {
        if (!isReviewedColorCode(color.colorCode) || !color.name) throw new Error("Unknown color");
        const result = {
          ...color,
          value: reviewedColorPalette[color.colorCode].value,
          isLight: reviewedColorPalette[color.colorCode].isLight,
        };
        colorMap.set(color.colorCode, result);
        return result;
      });
      return { ...tier, colors, number: `0${tier.rank}`, actionable: tier.rank <= 3 };
    });
  const looks = [...content.looks]
    .sort((a, b) => a.sortOrder - b.sortOrder)
    .map((look) => ({
      ...look,
      imageUrl: previewImageUrl(look.coverImage, origin, "display"),
      thumbnailUrl: previewImageUrl(look.coverImage, origin, "thumbnail"),
      colors: [...new Set(look.items.map((item) => item.colorCode))].map((code) => {
        const color = colorMap.get(code);
        if (!color) throw new Error("Unknown look color");
        return color;
      }),
    }));
  const publicDaily = projectPublicDaily(content.publicDaily);
  return {
    date: content.fortuneDate,
    dateLabel: `${content.fortuneDate.slice(0, 4)}年${Number(content.fortuneDate.slice(5, 7))}月${Number(content.fortuneDate.slice(8, 10))}日`,
    version: content.versions.contentVersion,
    calendar: content.calendar,
    ...(content.colorBasis === undefined ? {} : { colorBasis: { ...content.colorBasis } }),
    publicDaily,
    contextLabel: "",
    notice: "",
    tiers,
    looks,
    selectedLook: entry.lookId
      ? (looks.find((look) => look.lookId === entry.lookId) ?? null)
      : null,
    balanceSuggestion: content.balanceSuggestion,
    formulas: content.outfitFormulas.map((formula) => ({
      ...formula,
      slots: formula.slots.map((slot) => ({
        ...slot,
        colorNames: slot.colorCodes
          .map((code) => {
            const color = colorMap.get(code);
            if (!color) throw new Error("Unknown formula color");
            return color.name;
          })
          .join("、"),
      })),
    })),
    basis: content.basis,
    ...(content.audience === undefined && entry.audience === undefined
      ? {}
      : { audience: content.audience ?? entry.audience }),
  };
}

export function projectPublicDaily(value: DailyContent["publicDaily"]): PublicDailyView | null {
  if (!isPublicDailySummary(value)) return null;
  const items = value.zodiacs.items.map((item) => ({
    ...item,
    iconPath: ZODIAC_ICON_PATHS[item.iconKey] ?? "/assets/zodiac/seal.svg",
  }));
  if (value.numbers.values.length !== 3 || items.length !== 3) return null;
  return {
    ...value,
    zodiacs: { ...value.zodiacs, items },
    zodiacReadings: projectZodiacReadings(
      value.zodiacReadings,
      new Set(items.map((item) => item.name)),
    ),
    almanac: projectAlmanac(value.almanac),
  };
}

function projectAlmanac(value: unknown): AlmanacView | null {
  if (!isPublicDailyAlmanac(value)) return null;
  return { ...value, yiText: value.yi.join("、"), jiText: value.ji.join("、") };
}

function projectZodiacReadings(
  value: unknown,
  recommendedNames: ReadonlySet<string>,
): ZodiacReadingsView | null {
  if (!isPublicZodiacReadings(value)) return null;
  return {
    algorithmVersion: value.algorithmVersion,
    items: value.items.map((item) => {
      const iconPath = ZODIAC_ICON_PATHS[item.iconKey]!;
      const slug = iconPath.slice(iconPath.lastIndexOf("/") + 1, -4);
      return {
        ...item,
        iconPath,
        anchorId: `zodiac-reading-${slug}`,
        recommended: recommendedNames.has(item.name),
      };
    }),
  };
}

function isPublicDailySummary(value: unknown): value is PublicDaily {
  if (!record(value) || !record(value.fortune) || !record(value.numbers) || !record(value.zodiacs))
    return false;
  // V2 is one complete generation; only legacy V1 keeps the optional-panel
  // degradation behavior for malformed historical readings or almanac data.
  if (value.fortune.algorithmVersion === "public-daily-fortune-v2")
    return isCompletePublicDailySummary(value);
  if (
    record(value.zodiacReadings) &&
    value.zodiacReadings.algorithmVersion === "daily-zodiac-reading-v2"
  )
    return false;
  const fortune = value.fortune;
  const numbers = value.numbers;
  const zodiacs = value.zodiacs;
  const values = numbers.values;
  const items = zodiacs.items;
  return (
    fortune.algorithmVersion === "public-daily-fortune-v1" &&
    typeof fortune.title === "string" &&
    typeof fortune.summary === "string" &&
    typeof fortune.action === "string" &&
    typeof fortune.disclaimer === "string" &&
    numbers.algorithmVersion === "date-seed-sha256-v1-compatible" &&
    numbers.count === 3 &&
    numbers.pool === 49 &&
    Array.isArray(values) &&
    values.length === 3 &&
    values.every(
      (value) => typeof value === "number" && Number.isInteger(value) && value >= 1 && value <= 49,
    ) &&
    new Set(values).size === 3 &&
    zodiacs.algorithmVersion === "daily-zodiac-relations-v1" &&
    Array.isArray(items) &&
    items.length === 3 &&
    items.every(
      (item) =>
        record(item) &&
        typeof item.name === "string" &&
        typeof item.iconKey === "string" &&
        item.iconKey.startsWith("zodiac-"),
    )
  );
}

function previewImageUrl(
  image: DailyContent["looks"][number]["coverImage"],
  origin: string,
  variant: components["schemas"]["PublicImageVariant"],
): string {
  const source = imageUrl(image.url, origin);
  // Only our controlled route supports variants; preserve external/signed URLs exactly.
  const controlled = `${origin}/api/v1/image-assets/${encodeURIComponent(image.assetId)}`;
  return source === controlled ? `${source}?variant=${variant}` : source;
}

function failureMessage(data: unknown): string {
  if (
    record(data) &&
    record(data.error) &&
    record(data.error.details) &&
    data.error.details.availability === "future"
  ) {
    return "该日期暂未开放穿搭，请选择未来30日内的日期。";
  }
  const code =
    record(data) && record(data.error) ? data.error.code : record(data) ? data.code : null;
  switch (code) {
    case "PUBLIC_ACCESS_STOPPED":
      return "内容服务暂时关闭，请稍后再来。";
    case "VERSION_WITHDRAWN":
    case "HISTORICAL_CONTENT_EXPIRED":
      return "这份分享内容已停止展示，请返回查看当前内容。";
    case "CONTENT_NOT_FOUND":
    case "CONTENT_NOT_READY":
      return "这一天暂时没有可查看的穿搭内容，可选择其他日期。";
    default:
      return "暂时无法加载，请检查网络后重试。";
  }
}

function diagnosticMessage(error: unknown): string {
  const detail =
    record(error) && typeof error.errMsg === "string"
      ? error.errMsg
      : error instanceof Error
        ? error.message
        : "未知错误";
  return `网络诊断：${detail.slice(0, 160)}`;
}

export async function loadContent(
  entry: Entry,
  transport: Transport,
  origin: string,
  diagnostics = false,
): Promise<LoadResult> {
  try {
    const response = await transport(contentPath(entry));
    if (response.status !== 200) {
      const message = failureMessage(response.data);
      return {
        ok: false,
        message:
          diagnostics && message === "暂时无法加载，请检查网络后重试。"
            ? `网络诊断：接口返回 HTTP ${response.status}`
            : message,
      };
    }
    if (!record(response.data) || !record(response.data.content))
      return {
        ok: false,
        message: diagnostics
          ? "网络诊断：接口返回 HTTP 200，但缺少内容"
          : "内容暂不可用，请稍后刷新。",
      };
    if (entry.posterScene) {
      const landing =
        response.data as unknown as components["schemas"]["MiniProgramPosterLandingResponse"];
      if (
        landing.fortuneDate !== entry.fortuneDate ||
        landing.content.fortuneDate !== entry.fortuneDate ||
        typeof landing.sourceVersionMatches !== "boolean" ||
        (landing.kind ?? "outfit") !== (entry.kind ?? "outfit") ||
        (landing.kind === "fortune" && landing.audience !== undefined)
      )
        throw new Error("Invalid poster entry");
      // Resolve a public locator, then load a normal date representation with its own safety TTL.
      const current = await loadContent(
        {
          fortuneDate: landing.fortuneDate,
          ...(landing.kind === undefined ? {} : { kind: landing.kind }),
          ...(landing.audience === undefined ? {} : { audience: landing.audience }),
          expectedContentVersion: landing.content.versions.contentVersion,
        },
        transport,
        origin,
        diagnostics,
      );
      if (current.ok && !landing.sourceVersionMatches)
        current.view.notice = "内容已更新，正在展示当前可用版本。";
      return current;
    }
    const ttlMs = representationTtl(response, Boolean(entry.fortuneDate));
    if (ttlMs <= 0) return { ok: false, message: "内容正在更新，请稍后刷新。" };
    // Wire 类型只来自 OpenAPI；视图投影检查实际使用的数据，失败时整包拒绝。
    const payload = response.data as unknown as TodayResponse | DailyResponse;
    const view = projectContent(payload.content, origin, entry);
    if (!entry.fortuneDate) {
      const today = payload as TodayResponse;
      if (today.publicContentContext.servedFortuneDate !== view.date)
        throw new Error("Mixed content date");
      const ctx = today.requestContext;
      view.civilDate = ctx.civilDate;
      view.contextLabel = `${ctx.civilDate} · ${ctx.shichen}时`;
      view.notice = today.publicContentContext.advancedFromCivilDate
        ? "已为你准备下一日的穿搭内容"
        : "";
      if (ctx.crossedDayBoundary) view.notice = "已进入次日子时";
    } else {
      const daily = payload as DailyResponse;
      if (
        daily.requestedFortuneDate !== view.date ||
        daily.resolution.servedContentVersion !== view.version
      )
        throw new Error("Mixed content version");
      view.notice = daily.resolution.versionChanged ? "内容已更新，正在展示当前可用版本。" : "";
    }
    return { ok: true, view, ttlMs };
  } catch (error) {
    return {
      ok: false,
      message: diagnostics ? diagnosticMessage(error) : "暂时无法加载，请检查网络后重试。",
    };
  }
}

export type ViewState = {
  status: "loading" | "ready" | "error";
  view: ContentView | null;
  message: string;
};
type Timer = {
  schedule: (callback: () => void, delay: number) => number;
  cancel: (handle: number) => void;
};

export class ContentSession {
  private revision = 0;
  private active = false;
  private timeout: number | null = null;
  private current: ContentView | null = null;
  private validUntil = 0;

  constructor(
    private readonly load: () => Promise<LoadResult>,
    private readonly render: (state: ViewState) => void,
    private readonly timer: Timer,
  ) {}

  get view(): ContentView | null {
    return this.current;
  }

  async show(initial?: LoadResult): Promise<void> {
    this.active = true;
    if (initial?.ok && initial.ttlMs > 0) {
      this.accept(initial);
      return;
    }
    // 短暂离开分享页后，仍在服务端允许的展示期限内就保持画面，同时重新核对版本。
    await this.refresh(this.current !== null && Date.now() < this.validUntil);
  }

  suspend(): void {
    this.active = false;
    this.revision++;
    if (this.timeout !== null) this.timer.cancel(this.timeout);
    this.timeout = null;
    if (Date.now() >= this.validUntil) this.clear(false);
  }

  hide(render = true): void {
    this.active = false;
    this.revision++;
    this.clear(render);
  }

  private clear(render = true): void {
    if (this.timeout !== null) this.timer.cancel(this.timeout);
    this.timeout = null;
    this.current = null;
    this.validUntil = 0;
    if (render) this.render({ status: "loading", view: null, message: "" });
  }

  private accept(result: Extract<LoadResult, { ok: true }>): void {
    if (this.timeout !== null) this.timer.cancel(this.timeout);
    this.current = result.view;
    this.validUntil = Date.now() + result.ttlMs;
    this.render({ status: "ready", view: result.view, message: "" });
    this.timeout = this.timer.schedule(() => {
      void this.refresh();
    }, result.ttlMs);
  }

  async refresh(retainCurrent = false): Promise<void> {
    if (!this.active) return;
    const revision = ++this.revision;
    if (retainCurrent && this.current && Date.now() < this.validUntil) {
      if (this.timeout !== null) this.timer.cancel(this.timeout);
      this.timeout = this.timer.schedule(() => {
        if (this.active && revision === this.revision) this.clear();
      }, this.validUntil - Date.now());
    } else this.clear();
    const result = await this.load();
    if (!this.active || revision !== this.revision) return;
    if (!result.ok) {
      this.clear(false);
      this.render({ status: "error", view: null, message: result.message });
      this.timeout = this.timer.schedule(() => {
        void this.refresh();
      }, RETRY_DELAY_MS);
      return;
    }
    this.accept(result);
  }
}
