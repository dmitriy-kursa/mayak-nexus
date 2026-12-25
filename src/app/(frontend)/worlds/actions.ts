"use server";
import { favoriteRowId } from "@/lib/favorites";
import { session } from "../session";

/**
 * v0.6.16 — добавить запись в избранное или убрать из него.
 *
 * Закладка личная: строка коллекции `favorites` привязана к пользователю из сессии.
 * Добавить можно только запись, которую пользователь и так видит (проверка доступа —
 * тем же запросом, что и на странице записи), и только запись канона.
 */
export type FavoriteResult = {
  ok: boolean;
  favorite?: boolean;
  error?: string;
};

export async function toggleFavorite(entityId: number): Promise<FavoriteResult> {
  const { payload, user } = await session();
  if (!user)
    return {
      ok: false,
      error: "Войдите в учётную запись, чтобы добавлять записи в избранное.",
    };
  const id = Number(entityId);
  if (!Number.isSafeInteger(id) || id <= 0)
    return { ok: false, error: "Запись не найдена." };

  const entity = await payload
    .findByID({
      collection: "entities",
      id,
      user,
      overrideAccess: false,
      draft: false,
      depth: 0,
      select: { id: true, stage: true, _status: true, proposalFor: true },
      disableErrors: true,
    })
    .catch(() => null);
  if (!entity || entity.stage !== "canon" || entity._status !== "published")
    return { ok: false, error: "Запись не найдена или недоступна." };

  try {
    const rowId = await favoriteRowId(payload, user.id, id);
    if (rowId) {
      await payload.delete({
        collection: "favorites",
        id: rowId,
        overrideAccess: true,
      });
      return { ok: true, favorite: false };
    }
    await payload.create({
      collection: "favorites",
      data: { user: user.id, entity: id },
      overrideAccess: true,
    });
    return { ok: true, favorite: true };
  } catch {
    return { ok: false, error: "Не получилось изменить избранное. Попробуйте ещё раз." };
  }
}
