import { it, expect } from "vitest";
import { FavoritesService } from "./favorites.service";
import type { FavoritesStore, FavoriteRecord } from "./favorites.store";
import type { DailyContentReader } from "../today/daily-content.controller";
import { createDemoDailyContent } from "../today/demo-published-content.reader";
it("allows an already public future date to be saved and read through account favorites", async () => {
  const content = createDemoDailyContent("2026-09-19");
  if (!content) throw Error("Missing fixture");
  const rows: FavoriteRecord[] = [];
  const store: FavoritesStore = {
    async list() {
      return { records: rows, total: rows.length };
    },
    async get() {
      return rows[0] ?? null;
    },
    async save(_user, row) {
      rows.push(row);
      return true;
    },
    async remove() {
      rows.splice(0);
    },
  };
  const reader: DailyContentReader = {
    async read() {
      return {
        kind: "ready",
        contentVersion: content.versions.contentVersion,
        etag: "future",
        cacheControl: "no-store",
        body: {
          content,
          requestedFortuneDate: content.fortuneDate,
          resolution: {
            expectedContentVersion: null,
            servedContentVersion: content.versions.contentVersion,
            versionChanged: false,
            reason: "current",
          },
        },
      };
    },
  };
  const service = new FavoritesService(store, reader, {
    now: () => new Date("2026-09-17T02:00:00.000Z"),
  });
  const look = content.looks[0]!;
  expect(
    await service.save("user", content.fortuneDate, look.lookId, content.versions.contentVersion),
  ).toBe("saved");
  expect((await service.list("user", 0)).items[0]?.preview?.title).toBe(look.title);
});
