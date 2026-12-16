"use client";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { send } from "./actions";
import s from "./desk.module.css";

/** Отправка черновика прямо из списка, без открытия формы. */
export function SendButton({ id }: { id: number }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [pending, startTransition] = useTransition();
  const locked = busy || pending;

  return (
    <span className={s.sendWrap}>
      <button
        type="button"
        className={s.send}
        disabled={locked}
        onClick={async () => {
          setBusy(true);
          setError("");
          const result = await send(id);
          setBusy(false);
          if (result.error) {
            setError(result.error);
            return;
          }
          startTransition(() => router.refresh());
        }}
      >
        {busy ? "Отправляем…" : "Отправить на рассмотрение"}
      </button>
      {error && (
        <span className={s.sendError} role="alert">
          {error}
        </span>
      )}
    </span>
  );
}
