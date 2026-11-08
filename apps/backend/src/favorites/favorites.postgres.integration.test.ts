import { randomUUID } from "node:crypto";
import { Pool } from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { PostgresFavoritesStore } from "./favorites.store";
const url = process.env.FIVE_FAVORITES_TEST_DATABASE_URL;
(url ? describe : describe.skip)("Durable account favorites", () => {
  let pool: Pool, store: PostgresFavoritesStore;
  const user = randomUUID(),
    other = randomUUID();
  const row = (lookId: string) => ({
    fortuneDate: "2026-08-09",
    lookId,
    contentVersion: "version-1",
    savedAt: "2026-09-11T08:00:00.000Z",
  });
  beforeAll(async () => {
    pool = new Pool({ connectionString: url, max: 8 });
    store = new PostgresFavoritesStore(pool);
    for (const id of [user, other])
      await pool.query(
        "INSERT INTO wechat_users(user_id,app_id,open_id,created_at,last_login_at) VALUES($1,'favorites-test',$2,now(),now())",
        [id, id],
      );
  });
  afterAll(async () => {
    await pool.query("DELETE FROM wechat_users WHERE user_id=ANY($1::uuid[])", [[user, other]]);
    await pool.end();
  });
  it("enforces a 100 item cap during concurrent writes and preserves idempotence", async () => {
    const result = await Promise.all(
      Array.from({ length: 110 }, (_, i) => store.save(user, row("look-" + i))),
    );
    expect(result.filter(Boolean)).toHaveLength(100);
    expect((await store.list(user, 0)).total).toBe(100);
    const first = (await store.list(user, 0)).records[0];
    if (!first) throw new Error("Missing favorite");
    expect(await store.save(user, { ...first, savedAt: "2026-09-12T08:00:00.000Z" })).toBe(true);
    expect((await store.get(user, first.fortuneDate, first.lookId))?.savedAt).toBe(first.savedAt);
    expect(await store.save(user, { ...first, contentVersion: "version-2" })).toBe(true);
    expect((await store.get(user, first.fortuneDate, first.lookId))?.contentVersion).toBe(
      "version-2",
    );
  });
  it("persists across connections and scopes deletion and pagination to the account", async () => {
    const next = new PostgresFavoritesStore(pool),
      page = await next.list(user, 0),
      second = await next.list(user, 20);
    expect(page.records).toHaveLength(20);
    expect(second.records).toHaveLength(20);
    expect(new Set([...page.records, ...second.records].map((v) => v.lookId)).size).toBe(40);
    const first = page.records[0];
    if (!first) throw new Error("Missing favorite");
    expect((await next.list(other, 0)).total).toBe(0);
    await next.remove(other, first.fortuneDate, first.lookId);
    expect(await next.get(user, first.fortuneDate, first.lookId)).not.toBeNull();
    await next.remove(user, first.fortuneDate, first.lookId);
    expect(await next.get(user, first.fortuneDate, first.lookId)).toBeNull();
    expect(await next.save(user, row("freed-slot"))).toBe(true);
  });
});
