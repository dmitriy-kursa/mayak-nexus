"use client";
import { useState, type ReactNode } from "react";

/**
 * v0.6.29 — картинка записи с запасным вариантом.
 *
 * Своя картинка или картинка по умолчанию не загрузилась (файл ещё не сгенерирован,
 * битый адрес) — показываем `fallback`: значок типа записи, а не пустую рамку
 * и не чужой пейзаж.
 */
export function CoverImage({
  src,
  alt = "",
  fallback = null,
}: {
  src?: string | null;
  alt?: string;
  fallback?: ReactNode;
}) {
  const [failed, setFailed] = useState(false);
  if (!src || failed) return <>{fallback}</>;
  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img src={src} alt={alt} loading="lazy" onError={() => setFailed(true)} />
  );
}
