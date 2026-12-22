"use server";

import type { SearchResult } from "@/lib/search";
import { searchRecords } from "@/lib/search";
import { clipQuery } from "@/lib/searchText";
import { session } from "../session";

export type SearchActionInput = {
  q?: string;
  scope?: string;
  world?: string;
  type?: string;
};

/**
 * Живая выдача для окна поиска. Действие публичное, как и сама страница,
 * поэтому доступ проверяется внутри searchRecords от имени вошедшего
 * пользователя: закрытое и чужие черновики в ответ не попадают.
 */
export async function searchAction(input: SearchActionInput): Promise<SearchResult> {
  const { payload, user } = await session();
  return searchRecords(payload, user, {
    q: clipQuery(input?.q),
    scope: input?.scope === "world" ? "world" : "all",
    worldSlug: typeof input?.world === "string" ? input.world.slice(0, 80) : undefined,
    type: typeof input?.type === "string" ? input.type.slice(0, 40) : undefined,
  });
}
