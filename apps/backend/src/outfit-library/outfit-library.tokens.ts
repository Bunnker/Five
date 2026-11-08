import { timingSafeEqual } from "node:crypto";

import { outfitHash } from "./outfit-library.rules";
import type { LibraryListFilters } from "./outfit-library.types";

export function outfitEtag(kind: string, id: string, revision: number): string {
  return `"outfit-${outfitHash({ kind, id, revision }).slice(0, 40)}"`;
}

export type OutfitCursorPosition = { sort: string; id: string };

export class OutfitLibraryCursor {
  constructor(private readonly sign: (payload: string) => Buffer) {}

  private scope(kind: string, filters: LibraryListFilters): string {
    const rest = Object.fromEntries(
      Object.entries(filters).filter(([key]) => key !== "cursor" && key !== "limit"),
    );
    return outfitHash({ kind, filters: rest }).slice(0, 16);
  }

  encode(kind: string, filters: LibraryListFilters, position: OutfitCursorPosition): string {
    const payload = Buffer.from(
      JSON.stringify([1, this.scope(kind, filters), position.sort, position.id]),
    ).toString("base64url");
    const token = `${payload}.${this.sign(payload).toString("base64url")}`;
    if (token.length > 256) throw new Error("Outfit cursor exceeds the contract limit");
    return token;
  }

  decode(kind: string, filters: LibraryListFilters): OutfitCursorPosition | null {
    if (filters.cursor === undefined) return null;
    const parts = filters.cursor.split(".");
    if (parts.length !== 2) throw new Error("invalid_cursor");
    const [payload, mac] = parts;
    if (!payload || !mac || !/^[A-Za-z0-9_-]+$/u.test(payload) || !/^[A-Za-z0-9_-]+$/u.test(mac))
      throw new Error("invalid_cursor");
    const signature = Buffer.from(mac, "base64url");
    const expected = this.sign(payload);
    if (signature.length !== expected.length || !timingSafeEqual(signature, expected))
      throw new Error("invalid_cursor");
    let values: unknown;
    try {
      values = JSON.parse(Buffer.from(payload, "base64url").toString("utf8"));
    } catch {
      throw new Error("invalid_cursor");
    }
    if (
      !Array.isArray(values) ||
      values.length !== 4 ||
      values[0] !== 1 ||
      values[1] !== this.scope(kind, filters) ||
      typeof values[2] !== "string" ||
      values[2].length > 40 ||
      typeof values[3] !== "string" ||
      values[3].length < 1 ||
      values[3].length > 80
    )
      throw new Error("invalid_cursor");
    return { sort: values[2], id: values[3] };
  }
}
