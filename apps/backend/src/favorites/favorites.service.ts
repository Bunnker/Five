import type { components } from "@five/api-contract";
import type { Clock } from "../request-context/request-context-resolver";
import type { DailyContentReader } from "../today/daily-content.controller";
import type { FavoriteRecord, FavoritesStore } from "./favorites.store";
export const FAVORITES_SERVICE = Symbol("FAVORITES_SERVICE");
export class FavoritesService {
  constructor(
    private readonly store: FavoritesStore,
    private readonly content: DailyContentReader,
    private readonly clock: Clock,
  ) {}
  private async look(record: Pick<FavoriteRecord, "fortuneDate" | "lookId" | "contentVersion">) {
    const results = await Promise.all(
      ([undefined, "women", "men"] as const).map((audience) =>
        this.content.read({
          fortuneDate: record.fortuneDate,
          expectedContentVersion: record.contentVersion,
          ...(audience === undefined ? {} : { audience }),
        }),
      ),
    );
    const current = results.filter((result) => result.kind === "ready");
    if (current.length === 0) return { kind: "missing" } as const;
    // The date reader already enforces visibility; saved future dates are also
    // available for deliberate browsing and favorites under Issue #59.
    if (current.some((result) => result.contentVersion !== record.contentVersion))
      return { kind: "changed" } as const;
    const matches = current.flatMap((result) =>
      result.body.content.fortuneDate === record.fortuneDate
        ? result.body.content.looks.filter((item) => item.lookId === record.lookId)
        : [],
    );
    // The legacy projection may repeat the same look. Distinct channel facts
    // sharing an ID are ambiguous and must never be guessed from user preference.
    const unique = new Map(matches.map((look) => [JSON.stringify(look), look]));
    const look = unique.size === 1 ? [...unique.values()][0] : undefined;
    return look ? ({ kind: "ready", look } as const) : ({ kind: "missing" } as const);
  }
  async list(userId: string, offset: number): Promise<components["schemas"]["OutfitFavoriteList"]> {
    const page = await this.store.list(userId, offset);
    // At most 20 bounded public projections. No stored preview can revive a withdrawn asset.
    const items = [];
    for (const record of page.records) {
      const result = await this.look(record);
      items.push({
        ...record,
        preview:
          result.kind === "ready"
            ? {
                title: result.look.title,
                imageUrl: result.look.coverImage.url,
                aiLabel: result.look.coverImage.aiDisclosure ?? "",
              }
            : null,
      });
    }
    return {
      items,
      total: page.total,
      nextOffset: offset + items.length < page.total ? offset + items.length : null,
    };
  }
  async state(
    userId: string,
    date: string,
    lookId: string,
  ): Promise<components["schemas"]["OutfitFavoriteState"]> {
    const row = await this.store.get(userId, date, lookId);
    return { saved: row !== null, contentVersion: row?.contentVersion ?? null };
  }
  async save(userId: string, date: string, lookId: string, version: string) {
    const record = {
      fortuneDate: date,
      lookId,
      contentVersion: version,
      savedAt: this.clock.now().toISOString(),
    };
    const result = await this.look(record);
    if (result.kind !== "ready") return result.kind;
    return (await this.store.save(userId, record)) ? "saved" : "full";
  }
  remove(userId: string, date: string, lookId: string) {
    return this.store.remove(userId, date, lookId);
  }
}
