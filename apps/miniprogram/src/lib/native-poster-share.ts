import { sharePath, type ContentSession, type ShareContentKind } from "./content";
import { downloadPosterImage, miniPosterUrl } from "./share-cover";

/** The only distribution UI is WeChat's own sheet. Its completion is not a send receipt. */
export class NativePosterShare {
  private revision = 0;
  private pending = false;
  private cancelTransfer?: () => void;
  constructor(
    private readonly state: (busy: boolean) => void,
    private readonly download: (
      url: string,
      registerCancellation?: (cancel: () => void) => void,
    ) => Promise<string> = downloadPosterImage,
  ) {}
  cancel(): void {
    this.revision++;
    this.pending = false;
    const cancel = this.cancelTransfer;
    this.cancelTransfer = undefined;
    cancel?.();
    this.state(false);
  }
  async open(
    session: Pick<ContentSession, "view" | "refresh"> | undefined,
    isActive: () => boolean,
    lookId?: string,
    kind: ShareContentKind = "outfit",
  ): Promise<void> {
    if (this.pending || !session?.view || !isActive()) return;
    const revision = ++this.revision;
    this.pending = true;
    this.state(true);
    try {
      await session.refresh(true);
      const view = session.view;
      if (revision !== this.revision || !isActive()) return;
      if (!view) {
        wx.showToast({ title: "内容已更新，请重新查看", icon: "none" });
        return;
      }
      const path = await this.download(miniPosterUrl(view, kind), (cancel) => {
        if (revision !== this.revision || !isActive()) {
          cancel();
          return;
        }
        this.cancelTransfer = cancel;
      });
      if (revision !== this.revision || !isActive()) return;
      if (
        session.view?.date !== view.date ||
        session.view?.version !== view.version ||
        (kind === "outfit" && session.view?.audience !== view.audience)
      ) {
        wx.showToast({ title: "内容已更新，请重试", icon: "none" });
        return;
      }
      if (!path) {
        wx.showToast({ title: "海报暂未准备好，请稍后重试", icon: "none" });
        return;
      }
      const entrancePath = sharePath(
        view,
        lookId && view.looks.some((look) => look.lookId === lookId) ? lookId : undefined,
        kind,
      );
      if (
        typeof wx.showShareImageMenu === "function" &&
        (typeof wx.canIUse !== "function" || wx.canIUse("showShareImageMenu"))
      ) {
        wx.showShareImageMenu({
          path,
          needShowEntrance: true,
          entrancePath,
          fail: (error) => {
            if (revision === this.revision && isActive() && !/cancel/i.test(error.errMsg))
              wx.showToast({ title: "未能打开分享，请稍后重试", icon: "none" });
          },
        });
      } else {
        wx.previewImage({ current: path, urls: [path] });
        wx.showToast({ title: "长按图片保存或分享", icon: "none" });
      }
    } catch {
      if (revision === this.revision && isActive())
        wx.showToast({ title: "海报暂不可用，请稍后重试", icon: "none" });
    } finally {
      if (revision === this.revision) {
        this.cancelTransfer = undefined;
        this.pending = false;
        this.state(false);
      }
    }
  }
}
