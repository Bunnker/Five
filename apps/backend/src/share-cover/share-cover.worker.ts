import {
  miniCodeKey,
  miniPosterKey,
  posterScene,
  type MiniProgramCodeProvider,
} from "./mini-program-code";
import type { PosterAssetStore } from "../poster/poster-asset.store";
import { ShareCoverService } from "./share-cover.service";
import { ShareCoverRenderer, shareCoverKey } from "./share-cover-renderer";

export interface ShareCoverCandidate {
  date: string;
  version: string;
  audience?: "women" | "men";
}
const FORMATS = ["friend", "timeline"] as const;
const MAX_DATES_PER_CYCLE = 3;

/** Deterministic, reconstructable derivatives; no paid generation or new lifecycle state. */
export class ShareCoverWorker {
  private cursor = 0;
  constructor(
    private readonly candidates: () => Promise<ShareCoverCandidate[]>,
    private readonly service: ShareCoverService,
    private readonly store: PosterAssetStore,
    private readonly renderer: ShareCoverRenderer,
    private readonly codeProvider?: MiniProgramCodeProvider,
  ) {}

  async runOne(): Promise<{ generated: number; failed: number }> {
    const candidates = await this.candidates();
    const keys = new Set(await this.store.listKeys());
    const retained = new Set(
      candidates.flatMap(({ date, version, audience }) => [
        ...FORMATS.map((format) => shareCoverKey(date, version, format, audience)),
        ...(this.codeProvider
          ? [
              miniPosterKey(date, version, this.codeProvider.scope, audience),
              miniCodeKey(date, version, this.codeProvider.scope, audience),
            ]
          : []),
      ]),
    );
    // Never share a directory with PosterWorker's separate job-based garbage collector.
    for (const key of keys)
      if (
        (key.startsWith("cover-") ||
          (this.codeProvider && key.startsWith(`mini-code-${this.codeProvider.scope}-`))) &&
        !retained.has(key)
      )
        await this.store.delete(key);
    let generated = 0,
      failed = 0,
      attempted = 0;
    for (let offset = 0; offset < candidates.length; offset++) {
      const index = (this.cursor + offset) % candidates.length;
      const { date, version, audience } = candidates[index]!;
      const missing = FORMATS.filter(
        (format) => !keys.has(shareCoverKey(date, version, format, audience)),
      );
      const posterMissing =
        this.codeProvider &&
        !keys.has(miniPosterKey(date, version, this.codeProvider.scope, audience));
      if (!missing.length && !posterMissing) continue;
      if (attempted >= MAX_DATES_PER_CYCLE) {
        this.cursor = index;
        break;
      }
      try {
        const content = await this.service.content(date, version, audience);
        if (!content) continue;
        attempted++;
        for (const format of missing) {
          const body = await this.renderer.render(content, format);
          if (!(await this.service.content(date, version, audience))) break;
          await this.store.put(shareCoverKey(date, version, format, audience), body);
          generated++;
        }
        if (
          posterMissing &&
          this.codeProvider &&
          (await this.service.content(date, version, audience))
        ) {
          const codeKey = miniCodeKey(date, version, this.codeProvider.scope, audience);
          const code =
            (await this.store.read(codeKey)) ??
            (await this.codeProvider.generate(posterScene(date, version, audience)));
          if (!(await this.service.content(date, version, audience))) continue;
          await this.store.put(codeKey, code);
          const body = await this.renderer.renderPoster(content, code);
          if (!(await this.service.content(date, version, audience))) continue;
          await this.store.put(
            miniPosterKey(date, version, this.codeProvider.scope, audience),
            body,
          );
          generated++;
        }
      } catch {
        // A malformed day must not starve other dates. The next cycle can retry safely.
        failed++;
      }
    }
    return { generated, failed };
  }
}
