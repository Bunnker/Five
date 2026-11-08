"use client";

import { useEffect, useRef, useState } from "react";
import type { operations } from "@five/api-contract";
import type { AdminApiResult } from "../admin-api";
import { useAdminUnauthorizedHandler } from "../use-admin-unauthorized-handler";
import {
  describeLibraryError,
  outfitLibraryApi,
  type ImageProfile,
  type Template,
} from "./outfit-library-api";

export type LibraryTab = "templates" | "images";
export type CatalogueFilters = Omit<
  NonNullable<operations["listOutfitImages"]["parameters"]["query"]>,
  "cursor" | "limit"
>;
type ReadyList = {
  kind: "ready";
  templates: Template[];
  images: ImageProfile[];
  cursor: string | null;
};
type CatalogueList = { kind: "loading" } | { kind: "error"; message: string } | ReadyList;

async function readPage(
  tab: LibraryTab,
  filters: CatalogueFilters,
  cursor?: string,
): Promise<AdminApiResult<ReadyList>> {
  if (tab === "templates") {
    const result = await outfitLibraryApi.templates({
      month: filters.month,
      scenario: filters.scenario,
      limit: 20,
      cursor,
    });
    return result.ok
      ? {
          ...result,
          data: {
            kind: "ready",
            templates: result.data.items,
            images: [],
            cursor: result.data.nextCursor,
          },
        }
      : result;
  }
  const result = await outfitLibraryApi.images({ ...filters, limit: 20, cursor });
  return result.ok
    ? {
        ...result,
        data: {
          kind: "ready",
          templates: [],
          images: result.data.items,
          cursor: result.data.nextCursor,
        },
      }
    : result;
}

/** Keep one query and cursor together. A late page from an older filter must
 * never be appended to the operator's new search results. */
export function useLibraryCatalogue(tab: LibraryTab, revision: number) {
  const [filters, setFilters] = useState<CatalogueFilters>({});
  const [list, setList] = useState<CatalogueList>({ kind: "loading" });
  const [loadingMore, setLoadingMore] = useState(false);
  const [moreError, setMoreError] = useState<string | null>(null);
  const epoch = useRef(0);
  const pendingMore = useRef(false);
  const unauthorized = useAdminUnauthorizedHandler();

  useEffect(() => {
    const requestEpoch = ++epoch.current;
    pendingMore.current = false;
    setLoadingMore(false);
    setMoreError(null);
    setList({ kind: "loading" });
    void readPage(tab, filters).then((result) => {
      if (requestEpoch !== epoch.current) return;
      if (result.ok) setList(result.data);
      else if (!unauthorized(result.error.status))
        setList({ kind: "error", message: describeLibraryError(result.error) });
    });
    return () => {
      ++epoch.current;
    };
  }, [tab, filters, revision, unauthorized]);

  async function loadMore() {
    if (list.kind !== "ready" || !list.cursor || pendingMore.current) return;
    const requestEpoch = epoch.current;
    pendingMore.current = true;
    setLoadingMore(true);
    setMoreError(null);
    const result = await readPage(tab, filters, list.cursor);
    if (requestEpoch !== epoch.current) return;
    if (result.ok)
      setList({
        ...result.data,
        templates: [...list.templates, ...result.data.templates],
        images: [...list.images, ...result.data.images],
      });
    else if (!unauthorized(result.error.status)) setMoreError(describeLibraryError(result.error));
    pendingMore.current = false;
    setLoadingMore(false);
  }

  return { filters, setFilters, list, loadMore, loadingMore, moreError };
}
