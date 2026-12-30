import { atLeast } from "@/access";
import type { Entity } from "@/payload-types";
import { visibilityLabels } from "@/lib/entities";
import { session } from "../../../session";
import { worldsFor } from "./model";
import type { UpResult } from "./save";

// Что можно загружать из редактора. SVG сознательно не входит: он исполняет скрипты.
const PICTURE_TYPES = new Map([
  ["image/jpeg", ".jpg"],
  ["image/png", ".png"],
  ["image/webp", ".webp"],
  ["image/avif", ".avif"],
  ["image/gif", ".gif"],
]);
/** Потолок файла на своей площадке. В облаке платформа режет запрос раньше — клиент
 * сжимает большие картинки перед отправкой (`pictureClient.ts`). */
export const PICTURE_LIMIT = 8_000_000;

const pictureUrl = (id: number, filename: string | null | undefined) =>
  `/m/${id}${filename ? `/${encodeURIComponent(filename)}` : ""}`;

/**
 * v0.6.30 — загрузка картинки записи. Общий код для маршрута `/workspace/picture`
 * (обычный POST, без лимита серверных действий Next.js в 1 МБ) и серверного действия
 * `uploadPicture` (оставлено для совместимости).
 * Мир и видимость берутся у записи.
 */
export async function savePicture(form: FormData): Promise<UpResult> {
  const { user, payload } = await session();
  if (!user || !atLeast(user, "gm"))
    return { error: "Нужна учётная запись ведущего. Войдите заново." };

  const file = form.get("file");
  if (!(file instanceof File) || !file.size)
    return { error: "Файл не выбран." };
  if (file.size > PICTURE_LIMIT)
    return { error: "Файл больше 8 МБ. Уменьшите изображение и повторите." };
  if (!PICTURE_TYPES.has(file.type))
    return { error: "Подойдут JPEG, PNG, WebP, AVIF или GIF." };

  const world = (await worldsFor(payload, user)).find(
    (item) => item.id === Number(form.get("world")),
  );
  if (!world) return { error: "Мир больше не входит в ваши назначения." };

  const visibility = String(
    form.get("visibility") ?? "gm",
  ) as Entity["visibility"];
  if (!Object.hasOwn(visibilityLabels, visibility))
    return { error: "Выберите уровень видимости." };
  if (visibility === "owner" && user.role !== "lorekeeper")
    return { error: "Тайну ведёт только Хранитель." };
  if (visibility === "secret" && world.job === "Мастер")
    return { error: "Секретную информацию ведёт Куратор мира." };

  const alt = String(form.get("alt") ?? "")
    .trim()
    .slice(0, 300);
  const buffer = Buffer.from(await file.arrayBuffer());

  try {
    const doc = await payload.create({
      collection: "media",
      user,
      overrideAccess: false,
      depth: 0,
      data: {
        alt,
        world: world.id,
        visibility,
        // До первой публикации материала файл закрыт даже при открытой видимости.
        unpublished: true,
      },
      file: {
        data: buffer,
        mimetype: file.type,
        name: file.name || `picture${PICTURE_TYPES.get(file.type) ?? ""}`,
        size: buffer.length,
      },
    });
    return {
      picture: {
        id: doc.id,
        url: pictureUrl(doc.id, doc.filename),
        alt: doc.alt ?? "",
      },
    };
  } catch {
    return {
      error:
        "Не удалось загрузить файл. Проверьте формат и размер.",
    };
  }
}
