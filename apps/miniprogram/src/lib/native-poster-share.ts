import { apiOrigin } from "../config";
import { sharePath, type ContentSession } from "./content";
import { downloadShareImage } from "./share-cover";

/** The only distribution UI is WeChat's own sheet. Its completion is not a send receipt. */
export class NativePosterShare {
  private revision = 0;
  private pending = false;
  constructor(
    private readonly state: (busy: boolean) => void,
    private readonly download: (url: string) => Promise<string> = downloadShareImage,
  ) {}
  cancel(): void {
    this.revision++;
    this.pending = false;
    this.state(false);
  }
  async open(
    session: Pick<ContentSession, "view" | "refresh"> | undefined,
    isActive: () => boolean,
    lookId?: string,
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
      const path = await this.download(
        `${apiOrigin}/api/v1/mini-program-posters/${encodeURIComponent(view.date)}/${encodeURIComponent(view.version)}${view.audience && view.audience !== "all" ? `?audience=${view.audience}` : ""}`,
      );
      if (revision !== this.revision || !isActive()) return;
      if (
        session.view?.date !== view.date ||
        session.view?.version !== view.version ||
        session.view?.audience !== view.audience
      ) {
        wx.showToast({ title: "内容已更新，请重试", icon: "none" });
        return;
      }
      if (!path) {
        wx.showToast({ title: "日签暂未准备好，请稍后重试", icon: "none" });
        return;
      }
      const entrancePath = sharePath(
        view,
        lookId && view.looks.some((look) => look.lookId === lookId) ? lookId : undefined,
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
        wx.showToast({ title: "日签暂不可用，请稍后重试", icon: "none" });
    } finally {
      if (revision === this.revision) {
        this.pending = false;
        this.state(false);
      }
    }
  }
}
