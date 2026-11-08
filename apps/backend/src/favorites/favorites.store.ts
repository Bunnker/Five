import type { components } from "@five/api-contract";
import type { Pool } from "pg";
export type FavoriteRecord = Omit<components["schemas"]["OutfitFavorite"], "preview">;
export interface FavoritesStore {
  list(userId: string, offset: number): Promise<{ records: FavoriteRecord[]; total: number }>;
  get(userId: string, date: string, lookId: string): Promise<FavoriteRecord | null>;
  save(userId: string, record: FavoriteRecord): Promise<boolean>;
  remove(userId: string, date: string, lookId: string): Promise<void>;
}
const columns = `fortune_date::text AS "fortuneDate", look_id AS "lookId", content_version AS "contentVersion", to_char(saved_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS "savedAt"`;
export class PostgresFavoritesStore implements FavoritesStore {
  constructor(private readonly pool: Pool) {}
  async list(userId: string, offset: number) {
    const client = await this.pool.connect();
    try {
      await client.query("BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY");
      const count = await client.query<{ total: number }>(
        "SELECT count(*)::int AS total FROM outfit_favorites WHERE user_id=$1",
        [userId],
      );
      const rows = await client.query<FavoriteRecord>(
        `SELECT ${columns} FROM outfit_favorites WHERE user_id=$1 ORDER BY saved_at DESC, fortune_date, look_id LIMIT 20 OFFSET $2`,
        [userId, offset],
      );
      await client.query("COMMIT");
      return { records: rows.rows, total: count.rows[0]?.total ?? 0 };
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally {
      client.release();
    }
  }
  async get(userId: string, date: string, lookId: string) {
    return (
      (
        await this.pool.query<FavoriteRecord>(
          `SELECT ${columns} FROM outfit_favorites WHERE user_id=$1 AND fortune_date=$2 AND look_id=$3`,
          [userId, date, lookId],
        )
      ).rows[0] ?? null
    );
  }
  async save(userId: string, record: FavoriteRecord) {
    const client = await this.pool.connect();
    try {
      await client.query("BEGIN");
      // Serialize capacity checks for this account, including concurrent inserts of different looks.
      await client.query("SELECT user_id FROM wechat_users WHERE user_id=$1 FOR UPDATE", [userId]);
      const count = await client.query<{ total: number; existing: boolean }>(
        `SELECT count(*)::int AS total, coalesce(bool_or(fortune_date=$2 AND look_id=$3),false) AS existing FROM outfit_favorites WHERE user_id=$1`,
        [userId, record.fortuneDate, record.lookId],
      );
      const capacity = count.rows[0];
      if (!capacity) throw new Error("Capacity check unavailable");
      if (capacity.total >= 100 && !capacity.existing) {
        await client.query("COMMIT");
        return false;
      }
      await client.query(
        `INSERT INTO outfit_favorites(user_id,fortune_date,look_id,content_version,saved_at) VALUES($1,$2,$3,$4,$5)
        ON CONFLICT(user_id,fortune_date,look_id) DO UPDATE SET content_version=excluded.content_version, saved_at=excluded.saved_at
        WHERE outfit_favorites.content_version <> excluded.content_version`,
        [userId, record.fortuneDate, record.lookId, record.contentVersion, record.savedAt],
      );
      await client.query("COMMIT");
      return true;
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally {
      client.release();
    }
  }
  async remove(userId: string, date: string, lookId: string) {
    await this.pool.query(
      "DELETE FROM outfit_favorites WHERE user_id=$1 AND fortune_date=$2 AND look_id=$3",
      [userId, date, lookId],
    );
  }
}
