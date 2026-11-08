import type { BinaryImageAssetStore } from "./local-binary-image-asset.store";
import { prepareImagePreviews, type ImagePreviewStore } from "./image-previews";

export type ImagePreviewSource = { sha256: string; storageKey: string };
export class ImagePreviewWorker {
  private running = false;
  private prepared = new Set<string>();
  constructor(
    private readonly sources: () => Promise<ImagePreviewSource[]>,
    private readonly originals: BinaryImageAssetStore,
    private readonly previews: ImagePreviewStore,
  ) {}
  async runOne(): Promise<{ prepared: number; failed: number }> {
    if (this.running) return { prepared: 0, failed: 0 };
    this.running = true;
    const result = { prepared: 0, failed: 0 };
    try {
      for (const source of await this.sources()) {
        if (this.prepared.has(source.sha256)) continue;
        try {
          const bytes = await this.originals.read(source.storageKey);
          if (!bytes) {
            result.failed++;
            continue;
          }
          await prepareImagePreviews(this.previews, { bytes, sha256: source.sha256 });
          this.prepared.add(source.sha256);
          result.prepared++;
        } catch {
          result.failed++;
        }
      }
      return result;
    } finally {
      this.running = false;
    }
  }
}
