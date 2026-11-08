import type { components } from "@five/api-contract";
import { apiOrigin } from "../config";
import { sharePath, type ContentView } from "./content";

type Format = components["schemas"]["ShareCoverFormat"];
export const SHARE_FALLBACK = {
  friend: "/assets/share-brand-friend.png",
  timeline: "/assets/share-brand-timeline.png",
} as const;

export { isTimelineSinglePage } from "./runtime-scene";

function fallbackImage(format: Format): string {
  try {
    // The native share sheet can misresolve package URLs even when getImageInfo succeeds.
    // Materialize the bundled fallback as a wxfile path, just like a downloaded cover.
    const fs = wx.getFileSystemManager();
    const path = `${wx.env.USER_DATA_PATH}/five-share-brand-${format}-v2.png`;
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

export function downloadShareImage(url: string): Promise<string> {
  return new Promise((resolve) => {
    let finished = false;
    const timer = setTimeout(() => finish(""), 9_000);
    const finish = (path: string) => {
      if (finished) return;
      finished = true;
      clearTimeout(timer);
      resolve(path);
    };
    try {
      wx.downloadFile({
        url,
        timeout: 8_000,
        success: (result) => {
          if (result.statusCode !== 200 || !result.tempFilePath) return finish("");
          // Validate the downloaded image before letting a share callback use it.
          wx.getImageInfo({
            src: result.tempFilePath,
            success: () => finish(result.tempFilePath),
            fail: () => finish(""),
          });
        },
        fail: () => finish(""),
      });
    } catch {
      finish("");
    }
  });
}

/** Bound to one public representation; late downloads can never replace a newly selected day. */
export class ShareCoverSession {
  private key = "";
  private epoch = 0;
  private pending = false;
  private retryAt = 0;
  private images: Partial<Record<Format, string>> = {};
  constructor(private readonly load: (url: string) => Promise<string> = downloadShareImage) {}

  prepare(view: ContentView | null): void {
    const key = view ? JSON.stringify([view.date, view.version, view.audience]) : "";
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
        const url = `${apiOrigin}/api/v1/share-covers/${encodeURIComponent(view.date)}/${encodeURIComponent(view.version)}/${format}${view.audience && view.audience !== "all" ? `?audience=${view.audience}` : ""}`;
        const path = await this.load(url);
        if (this.epoch === epoch && path) this.images[format] = path;
      }),
    ).finally(() => {
      if (this.epoch === epoch) this.pending = false;
    });
  }

  image(view: ContentView | null, format: Format): string | undefined {
    return view && this.key === JSON.stringify([view.date, view.version, view.audience])
      ? this.images[format] || fallbackImage(format)
      : fallbackImage(format);
  }
}

function title(view: ContentView | null): string {
  return view
    ? `${view.dateLabel} · ${view.calendar.dayElementLabel}日穿搭参考`
    : "每日五行 · 穿搭参考";
}
export function friendShare(view: ContentView | null, covers?: ShareCoverSession, lookId?: string) {
  return {
    title: title(view),
    path: view ? sharePath(view, lookId) : "/pages/today/index",
    imageUrl: covers ? covers.image(view, "friend") : fallbackImage("friend"),
  };
}
export function timelineShare(
  view: ContentView | null,
  covers?: ShareCoverSession,
  lookId?: string,
) {
  return {
    title: title(view),
    query: view ? (sharePath(view, lookId).split("?")[1] ?? "") : "",
    imageUrl: covers ? covers.image(view, "timeline") : fallbackImage("timeline"),
  };
}
