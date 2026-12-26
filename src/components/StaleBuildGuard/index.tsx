"use client";
import { useEffect, useRef, useState } from "react";
import s from "./StaleBuildGuard.module.css";

/**
 * v0.6.21 — защита от устаревшей вкладки после выкладки.
 *
 * Номера серверных действий (Server Actions) привязаны к конкретной сборке.
 * Если страница была открыта до обновления сайта, её запрос приходит на новый
 * сервер со старым номером: сервер отвечает 404 с заголовком
 * `x-nextjs-action-not-found: 1`, а Next.js бросает
 * «Server Action "…" was not found on the server». В админке Payload это
 * выглядит как вечная загрузка (например, кнопка «Создать» у картинки).
 *
 * Компонент ловит такой ответ (и ту же ошибку в консоли) и показывает
 * понятное сообщение с кнопкой «Обновить страницу» вместо зависшего
 * индикатора. Сам он ничего не перезагружает — несохранённый ввод формы
 * остаётся за пользователем.
 */

const ACTION_NOT_FOUND_HEADER = "x-nextjs-action-not-found";
const STALE_MARKERS = [
  "was not found on the server",
  "Failed to find Server Action",
];

/** Текст ошибки говорит о том, что действие не найдено на сервере. */
export function isStaleActionMessage(text: string): boolean {
  return STALE_MARKERS.some((marker) => text.includes(marker));
}

export function StaleBuildGuard() {
  const [open, setOpen] = useState(false);
  const reloadButton = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    const original = window.fetch.bind(window);
    const show = () => setOpen(true);

    const patched: typeof window.fetch = async (input, init) => {
      const response = await original(input, init);
      // Заголовок читаем, тело не трогаем: ответ должен дойти до Next.js как есть.
      if (response.headers.get(ACTION_NOT_FOUND_HEADER) === "1") show();
      return response;
    };
    window.fetch = patched;

    const onError = (event: ErrorEvent) => {
      if (isStaleActionMessage(String(event.message ?? ""))) show();
    };
    const onRejection = (event: PromiseRejectionEvent) => {
      const reason: unknown = event.reason;
      const text =
        reason instanceof Error ? reason.message : String(reason ?? "");
      if (isStaleActionMessage(text)) show();
    };
    window.addEventListener("error", onError);
    window.addEventListener("unhandledrejection", onRejection);

    return () => {
      if (window.fetch === patched) window.fetch = original;
      window.removeEventListener("error", onError);
      window.removeEventListener("unhandledrejection", onRejection);
    };
  }, []);

  useEffect(() => {
    if (!open) return;
    reloadButton.current?.focus();
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") setOpen(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open]);

  if (!open) return null;

  return (
    <div className={s.shade}>
      <div
        className={s.dialog}
        role="alertdialog"
        aria-modal="true"
        aria-labelledby="stale-build-title"
        aria-describedby="stale-build-text"
      >
        <h2 id="stale-build-title">Страница открыта до обновления сайта</h2>
        <p id="stale-build-text">
          Действие не выполнено: сервер уже работает с новой версией, а эта
          вкладка — со старой. Обновите страницу и повторите действие.
          Несохранённый ввод формы при обновлении может пропасть.
        </p>
        <div className={s.actions}>
          <button
            ref={reloadButton}
            type="button"
            className={s.primary}
            onClick={() => window.location.reload()}
          >
            Обновить страницу
          </button>
          <button
            type="button"
            className={s.secondary}
            onClick={() => setOpen(false)}
          >
            Закрыть
          </button>
        </div>
      </div>
    </div>
  );
}
