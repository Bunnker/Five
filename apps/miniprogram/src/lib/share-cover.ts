import type { components } from "@five/api-contract";
import { apiOrigin } from "../config";
import { sharePath, type ContentView, type ShareContentKind } from "./content";

type Format = components["schemas"]["ShareCoverFormat"];
export const SHARE_FALLBACK = {
  friend: "/assets/share-brand-friend.png",
  timeline: "/assets/share-brand-timeline.png",
} as const;

export { isTimelineSinglePage } from "./runtime-scene";

/** Public fortune is shared by everyone; outfit derivatives retain their channel. */
export function shareImageQuery(view: ContentView, kind: ShareContentKind = "outfit"): string {
  if (kind === "fortune") return "?kind=fortune";
  return view.audience && view.audience !== "all" ? `?audience=${view.audience}` : "";
}

export function miniPosterUrl(view: ContentView, kind: ShareContentKind = "outfit"): string {
  return `${apiOrigin}/api/v1/mini-program-posters/${encodeURIComponent(view.date)}/${encodeURIComponent(view.version)}${shareImageQuery(view, kind)}`;
}

function coverIdentity(view: ContentView, kind: ShareContentKind): string {
  return JSON.stringify([view.date, view.version, kind, kind === "outfit" ? view.audience : null]);
}

function fallbackImage(format: Format): string {
  try {
    // The native share sheet can misresolve package URLs even when getImageInfo succeeds.
    // Materialize the bundled fallback as a wxfile path, just like a downloaded cover.
    const fs = wx.getFileSystemManager();
    const path = `${wx.env.USER_DATA_PATH}/five-share-brand-${format}-v4.png`;
    try {
      fs.accessSync(path);
    } catch {
      fs.copyFileSync(SHARE_FALLBACK[format].slice(1), path);
    }
    return path;
  } catch {
    // Keep an explicit answer-free image even when local storage is unavailable.
    return SHARE_FALLBACK[format];
  }
}

const COVER_DOWNLOAD_TIMEOUT_MS = 8_000;
const POSTER_DOWNLOAD_TIMEOUT_MS = 45_000;
const IMAGE_DECODE_TIMEOUT_MS = 8_000;
const NATIVE_CALLBACK_GRACE_MS = 1_000;

type RegisterImageCancellation = (cancel: () => void) => void;

function downloadVerifiedImage(
  url: string,
  downloadTimeoutMs: number,
  registerCancellation?: RegisterImageCancellation,
): Promise<string> {
  return new Promise((resolve) => {
    let finished = false;
    let task: WechatMiniprogram.DownloadTask | undefined;
    let timer: ReturnType<typeof setTimeout>;
    const finish = (path: string) => {
      if (finished) return;
      finished = true;
      clearTimeout(timer);
      resolve(path);
    };
    const cancel = () => {
      if (finished) return;
      finish("");
      // A missing native callback must neither keep the UI busy nor leave the transfer running.
      try {
        task?.abort();
      } catch {
        // The result is already settled if the native task cannot be aborted.
      }
    };
    timer = setTimeout(cancel, downloadTimeoutMs + NATIVE_CALLBACK_GRACE_MS);
    try {
      registerCancellation?.(cancel);
      if (finished) return;
      task = wx.downloadFile({
        url,
        timeout: downloadTimeoutMs,
        success: (result) => {
          if (finished) return;
          if (result.statusCode !== 200 || !result.tempFilePath) return finish("");
          clearTimeout(timer);
          // Long posters need a separate decode budget after their bytes have arrived.
          timer = setTimeout(() => finish(""), IMAGE_DECODE_TIMEOUT_MS);
          try {
            wx.getImageInfo({
              src: result.tempFilePath,
              success: () => finish(result.tempFilePath),
              fail: () => finish(""),
            });
          } catch {
            finish("");
          }
        },
        fail: () => finish(""),
      });
    } catch {
      finish("");
    }
  });
}

export function downloadShareImage(url: string): Promise<string> {
  return downloadVerifiedImage(url, COVER_DOWNLOAD_TIMEOUT_MS);
}

/** Complete twelve-zodiac posters are larger than the small native share cards. */
export function downloadPosterImage(
  url: string,
  registerCancellation?: RegisterImageCancellation,
): Promise<string> {
  return downloadVerifiedImage(url, POSTER_DOWNLOAD_TIMEOUT_MS, registerCancellation);
}

/** Bound to one public representation; late downloads can never replace a newly selected day. */
export class ShareCoverSession {
  private key = "";
  private epoch = 0;
  private pending = false;
  private retryAt = 0;
  private images: Partial<Record<Format, string>> = {};
  constructor(private readonly load: (url: string) => Promise<string> = downloadShareImage) {}

  prepare(view: ContentView | null, kind: ShareContentKind = "outfit"): void {
    const key = view ? coverIdentity(view, kind) : "";
    if (key !== this.key) {
      this.key = key;
      this.images = {};
      this.pending = false;
      this.retryAt = 0;
      this.epoch++;
    }
    if (!view || this.pending || Date.now() < this.retryAt) return;
    const formats = (["friend", "timeline"] as const).filter((format) => !this.images[format]);
    if (!formats.length) return;
    const epoch = this.epoch;
    this.pending = true;
    this.retryAt = Date.now() + 30_000;
    void Promise.allSettled(
      formats.map(async (format) => {
        const url = `${apiOrigin}/api/v1/share-covers/${encodeURIComponent(view.date)}/${encodeURIComponent(view.version)}/${format}${shareImageQuery(view, kind)}`;
        const path = await this.load(url);
        if (this.epoch === epoch && path) this.images[format] = path;
      }),
    ).finally(() => {
      if (this.epoch === epoch) this.pending = false;
    });
  }

  image(
    view: ContentView | null,
    format: Format,
    kind: ShareContentKind = "outfit",
  ): string | undefined {
    return view && this.key === coverIdentity(view, kind)
      ? this.images[format] || fallbackImage(format)
      : fallbackImage(format);
  }
}

function title(view: ContentView | null, kind: ShareContentKind): string {
  if (kind === "fortune")
    return view ? `${view.dateLabel} · 每日运势与十二生肖解读` : "每日五行 · 每日运势";
  return view
    ? `${view.dateLabel} · ${view.calendar.dayElementLabel}日穿搭参考`
    : "每日五行 · 穿搭参考";
}
export function friendShare(
  view: ContentView | null,
  covers?: ShareCoverSession,
  lookId?: string,
  kind: ShareContentKind = "outfit",
) {
  return {
    title: title(view, kind),
    path: view ? sharePath(view, lookId, kind) : "/pages/today/index",
    imageUrl: covers ? covers.image(view, "friend", kind) : fallbackImage("friend"),
  };
}
export function timelineShare(
  view: ContentView | null,
  covers?: ShareCoverSession,
  lookId?: string,
  kind: ShareContentKind = "outfit",
) {
  return {
    title: title(view, kind),
    query: view ? (sharePath(view, lookId, kind).split("?")[1] ?? "") : "",
    imageUrl: covers ? covers.image(view, "timeline", kind) : fallbackImage("timeline"),
  };
}
