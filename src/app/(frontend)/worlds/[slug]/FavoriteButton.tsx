"use client";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { toggleFavorite } from "../actions";
import styles from "../worlds.module.css";

/**
 * v0.6.16 — звёздочка «В избранное / Убрать из избранного» на карточке записи.
 * Доступна любому вошедшему пользователю; после ответа сервера список перерисовывается.
 */
export function FavoriteButton({
  entityId,
  initial,
}: {
  entityId: number;
  initial: boolean;
}) {
  const router = useRouter();
  const [on, setOn] = useState(initial);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [pending, startTransition] = useTransition();
  const locked = busy || pending;

  return (
    <span className={styles.favWrap}>
      <button
        type="button"
        className={styles.favorite}
        data-on={on ? "true" : "false"}
        aria-pressed={on}
        disabled={locked}
        title={on ? "Убрать из избранного" : "Добавить в избранное"}
        onClick={async () => {
          setBusy(true);
          setError("");
          try {
            const result = await toggleFavorite(entityId);
            if (!result.ok) {
              setError(result.error ?? "Не получилось изменить избранное.");
              return;
            }
            setOn(Boolean(result.favorite));
            startTransition(() => router.refresh());
          } catch {
            setError("Не получилось изменить избранное.");
          } finally {
            setBusy(false);
          }
        }}
      >
        <span aria-hidden="true">{on ? "★" : "☆"}</span>{" "}
        {on ? "В избранном" : "В избранное"}
      </button>
      {error && (
        <span className={styles.favError} role="alert">
          {error}
        </span>
      )}
    </span>
  );
}
