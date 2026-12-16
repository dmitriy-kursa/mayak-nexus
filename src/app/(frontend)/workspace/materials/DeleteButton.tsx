"use client";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { remove } from "./actions";
import s from "./desk.module.css";

/** Удаление черновика или заявки на доработке — всегда с подтверждением. */
export function DeleteButton({
  id,
  where = "card",
}: {
  id: number;
  where?: "card" | "form";
}) {
  const router = useRouter();
  const [ask, setAsk] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [pending, startTransition] = useTransition();
  const locked = busy || pending;

  async function erase() {
    if (locked) return;
    setBusy(true);
    setError("");
    const result = await remove(id);
    setBusy(false);
    if (result.error) {
      setError(result.error);
      return;
    }
    setAsk(false);
    startTransition(() => {
      // Если открыта карточка удалённой записи, возвращаемся к списку:
      // иначе страница с ?id= ответила бы «не найдено».
      const url = new URL(window.location.href);
      if (url.searchParams.get("id") === String(id)) {
        url.searchParams.delete("id");
        url.searchParams.delete("saved");
        router.replace(`${url.pathname}${url.search}`);
      }
      router.refresh();
    });
  }

  return (
    <span className={where === "form" ? s.dangerInForm : s.dangerWrap}>
      {ask ? (
        <span className={s.confirm}>
          Удалить насовсем?
          <button
            type="button"
            className={s.confirmYes}
            disabled={locked}
            onClick={() => void erase()}
          >
            {busy ? "Удаляем…" : "Да, удалить"}
          </button>
          <button
            type="button"
            className={s.confirmNo}
            disabled={locked}
            onClick={() => setAsk(false)}
          >
            Отмена
          </button>
        </span>
      ) : (
        <button
          type="button"
          className={s.remove}
          disabled={locked}
          onClick={() => setAsk(true)}
        >
          Удалить
        </button>
      )}
      {error && (
        <span className={s.sendError} role="alert">
          {error}
        </span>
      )}
    </span>
  );
}
