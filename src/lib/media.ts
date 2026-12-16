import type { Media } from "@/payload-types";

export type MediaRef = number | Media | null | undefined;

/** Достаём документ медиа из связи, не делая лишних запросов. */
export function mediaDoc(ref: MediaRef): Media | null {
  return typeof ref === "object" && ref !== null && "id" in ref ? ref : null;
}

/**
 * Ссылка на файл через проверяемый маршрут.
 * Прямые адреса хранилища наружу не отдаём: сначала проверяются права.
 */
export function mediaUrl(ref: MediaRef): string | undefined {
  // Связь может прийти числом, если запрос сделан без глубины.
  if (typeof ref === "number" && ref > 0) return `/m/${ref}`;
  const doc = mediaDoc(ref);
  if (!doc || !doc.id) return undefined;
  const name = doc.filename ? `/${encodeURIComponent(doc.filename)}` : "";
  return `/m/${doc.id}${name}`;
}

export function mediaAlt(ref: MediaRef): string {
  const doc = mediaDoc(ref);
  return doc?.alt?.trim() || "";
}

export const mediaVisibilityLabels = {
  public: "Открытый",
  closed: "Закрытый",
  gm: "Мастерская",
  secret: "Секретный",
  owner: "Тайна",
} as const;
