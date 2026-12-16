import type { Payload } from "payload";

/**
 * Убирает картинку удалённой записи, если на неё больше никто не ссылается.
 * Файл, привязанный к другой записи, не трогаем.
 */
export async function dropPicture(
  payload: Payload,
  pictureId: number,
  entityId: number,
): Promise<void> {
  try {
    const used = await payload.count({
      collection: "entities",
      overrideAccess: true,
      where: { image: { equals: pictureId } },
    });
    if (used.totalDocs) return;

    const file = await payload
      .findByID({
        collection: "media",
        id: pictureId,
        depth: 0,
        overrideAccess: true,
        disableErrors: true,
      })
      .catch(() => null);

    const linked =
      file &&
      (typeof file.entity === "object" && file.entity
        ? file.entity.id
        : file.entity);
    if (file && (!linked || Number(linked) === entityId)) {
      await payload.delete({
        collection: "media",
        id: file.id,
        depth: 0,
        overrideAccess: true,
      });
    }
  } catch {
    // Файл мог остаться в хранилище — запись уже удалена, ошибку не показываем.
  }
}
