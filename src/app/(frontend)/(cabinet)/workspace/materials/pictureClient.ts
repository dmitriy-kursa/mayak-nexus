import type { UpResult } from "./save";

/**
 * v0.6.30 — отправка картинки записи из браузера.
 *
 * 1. Большие картинки сначала ужимаются на устройстве (длина стороны до 2400, WebP):
 *    так фото с телефона в 5–15 МБ уходит файлом в сотни килобайт.
 * 2. Запрос идёт на маршрут `/workspace/picture`, а не через серверное действие Next.js:
 *    у действий тело ограничено 1 МБ, из-за чего был ответ 413.
 * 3. Файл, который всё равно не влезет в запрос облака (~4,5 МБ), отсекаем до отправки
 *    понятным сообщением вместо 413.
 */

const MAX_SIDE = 2400;
const COMPRESS_ABOVE = 900_000;
const REQUEST_SAFE = 3_800_000;

async function shrink(file: File): Promise<File> {
  if (file.type === "image/gif" || file.size <= COMPRESS_ABOVE) return file;
  try {
    const bitmap = await createImageBitmap(file);
    const scale = Math.min(1, MAX_SIDE / Math.max(bitmap.width, bitmap.height));
    const width = Math.max(1, Math.round(bitmap.width * scale));
    const height = Math.max(1, Math.round(bitmap.height * scale));
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext("2d");
    if (!ctx) return file;
    ctx.drawImage(bitmap, 0, 0, width, height);
    bitmap.close?.();
    const blob = await new Promise<Blob | null>((done) =>
      canvas.toBlob(done, "image/webp", 0.86),
    );
    if (!blob || blob.size >= file.size) return file;
    const name = (file.name || "picture").replace(/\.[^.]+$/, "") + ".webp";
    return new File([blob], name, { type: "image/webp" });
  } catch {
    // Браузер не смог прочитать картинку — отправляем как есть.
    return file;
  }
}

export async function sendPicture(form: FormData): Promise<UpResult> {
  const picked = form.get("file");
  if (!(picked instanceof File) || !picked.size)
    return { error: "Файл не выбран." };

  const file = await shrink(picked);
  if (file.size > REQUEST_SAFE)
    return {
      error:
        "Изображение слишком большое. Уменьшите его или сохраните в JPEG/WebP и повторите.",
    };
  form.set("file", file);

  try {
    const res = await fetch("/workspace/picture", {
      method: "POST",
      body: form,
      credentials: "same-origin",
    });
    if (res.status === 413)
      return {
        error:
          "Изображение слишком большое для загрузки. Уменьшите его и повторите.",
      };
    const data = (await res.json().catch(() => null)) as UpResult | null;
    if (!res.ok)
      return {
        error: data?.error ?? "Не удалось загрузить изображение — попробуйте ещё раз.",
      };
    return data ?? { error: "Не удалось загрузить изображение — попробуйте ещё раз." };
  } catch {
    return { error: "Не удалось загрузить изображение — проверьте соединение и повторите." };
  }
}
