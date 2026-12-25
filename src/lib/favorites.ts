import type { Payload } from "payload";

/**
 * v0.6.16 — избранные записи: чтение закладок пользователя.
 *
 * Коллекция `favorites` хранит пары «пользователь + запись». Все запросы здесь идут
 * с `overrideAccess: true`, потому что вызывающий код уже знает, чьё избранное читает
 * (пользователь берётся из сессии). Доступность самой записи проверяет тот, кто
 * показывает карточки: выборка записей идёт с `overrideAccess: false`.
 */

const idOf = (value: unknown): number => {
  const id = Number(
    typeof value === "object" && value ? (value as { id?: unknown }).id : value,
  );
  return Number.isSafeInteger(id) && id > 0 ? id : 0;
};

/** Какие из переданных записей уже в избранном у пользователя. */
export async function favoriteIdsFor(
  payload: Payload,
  userId: number | string | null | undefined,
  entityIds: readonly number[],
): Promise<Set<number>> {
  if (!userId || !entityIds.length) return new Set();
  const res = await payload
    .find({
      collection: "favorites",
      overrideAccess: true,
      depth: 0,
      pagination: false,
      limit: 0,
      where: {
        and: [
          { user: { equals: userId } },
          { entity: { in: [...entityIds] } },
        ],
      },
      select: { entity: true },
    })
    .catch(() => null);
  const ids = new Set<number>();
  for (const row of res?.docs ?? []) {
    const id = idOf((row as { entity?: unknown }).entity);
    if (id) ids.add(id);
  }
  return ids;
}

/** Все записи из избранного пользователя (ID) — от новых закладок к старым. */
export async function favoriteEntityIds(
  payload: Payload,
  userId: number | string | null | undefined,
): Promise<number[]> {
  if (!userId) return [];
  const res = await payload
    .find({
      collection: "favorites",
      overrideAccess: true,
      depth: 0,
      pagination: false,
      limit: 0,
      sort: ["-createdAt", "-id"],
      where: { user: { equals: userId } },
      select: { entity: true },
    })
    .catch(() => null);
  const ids: number[] = [];
  for (const row of res?.docs ?? []) {
    const id = idOf((row as { entity?: unknown }).entity);
    if (id && !ids.includes(id)) ids.push(id);
  }
  return ids;
}

/** Строка закладки «пользователь + запись», если она есть. */
export async function favoriteRowId(
  payload: Payload,
  userId: number | string,
  entityId: number,
): Promise<number> {
  const res = await payload
    .find({
      collection: "favorites",
      overrideAccess: true,
      depth: 0,
      limit: 1,
      where: {
        and: [
          { user: { equals: userId } },
          { entity: { equals: entityId } },
        ],
      },
    })
    .catch(() => null);
  return Number(res?.docs?.[0]?.id ?? 0) || 0;
}

/** В избранном ли запись у пользователя. */
export async function isFavorite(
  payload: Payload,
  userId: number | string | null | undefined,
  entityId: number,
): Promise<boolean> {
  if (!userId) return false;
  return (await favoriteRowId(payload, userId, entityId)) > 0;
}
