"use client";

import { useEffect, useState, type FormEvent } from "react";
import s from "../archive.module.css";

export function Avatar({
  initials,
  enabled,
  editable,
}: {
  initials: string;
  enabled: boolean;
  editable?: boolean;
}) {
  const [version, setVersion] = useState(0);
  const [missing, setMissing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  useEffect(() => {
    function refresh(event: Event) {
      const { missing, version } = (
        event as CustomEvent<{ missing: boolean; version: number }>
      ).detail;
      setMissing(missing);
      setVersion(version);
    }
    window.addEventListener("nexus:avatar-updated", refresh);
    return () => window.removeEventListener("nexus:avatar-updated", refresh);
  }, []);
  async function update(file?: File) {
    if (busy) return;
    if (
      file &&
      (!file.size ||
        file.size > 4_000_000 ||
        !["image/jpeg", "image/png", "image/webp"].includes(file.type))
    ) {
      setMessage("Выберите JPEG, PNG или WebP размером до 4 МБ.");
      return;
    }
    setBusy(true);
    setMessage("");
    try {
      const response = await fetch("/account/avatar", {
        method: file ? "POST" : "DELETE",
        body: file,
      });
      if (!response.ok) {
        setMessage(
          response.status === 415
            ? "Не удалось прочитать изображение. Выберите другой файл."
            : "Не удалось обновить аватар. Попробуйте ещё раз.",
        );
        return;
      }
      window.dispatchEvent(
        new CustomEvent("nexus:avatar-updated", {
          detail: { missing: !file, version: Date.now() },
        }),
      );
      setMessage(file ? "Аватар обновлён." : "Аватар удалён.");
    } catch {
      setMessage("Нет связи с сервером.");
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className={s.avatarBlock}>
      <div className={s.avatar} aria-hidden="true">
        {enabled && !missing ? (
          <img
            key={version}
            src={`/account/avatar?v=${version}`}
            alt=""
            onError={() => setMissing(true)}
          />
        ) : (
          initials
        )}
      </div>
      {editable &&
        (enabled ? (
          <>
            <label>
              Выбрать изображение
              <input
                type="file"
                accept="image/jpeg,image/png,image/webp"
                disabled={busy}
                onChange={(event) => {
                  const file = event.currentTarget.files?.[0];
                  if (file) void update(file);
                  event.currentTarget.value = "";
                }}
              />
            </label>
            {!missing && (
              <button
                type="button"
                disabled={busy}
                onClick={() => void update()}
              >
                Удалить аватар
              </button>
            )}
            <small>JPEG, PNG или WebP, до 4 МБ</small>
            <p role="status">{busy ? "Обновляем аватар…" : message}</p>
          </>
        ) : (
          <p>Хранилище аватаров ещё не подключено.</p>
        ))}
    </div>
  );
}

export function PasswordForm() {
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    const form = event.currentTarget;
    const fields = new FormData(form);
    const current = String(fields.get("current") ?? "");
    const password = String(fields.get("password") ?? "");
    if (password !== fields.get("confirm"))
      return setMessage("Новые пароли не совпадают.");
    if (current === password)
      return setMessage("Новый пароль должен отличаться от текущего.");
    setBusy(true);
    setMessage("");
    try {
      const response = await fetch("/account/password", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ current, password }),
      });
      if (!response.ok)
        return setMessage(
          response.status === 403
            ? "Проверьте текущий пароль."
            : "Не удалось изменить пароль. Попробуйте ещё раз.",
        );
      form.reset();
      setMessage("Пароль изменён.");
    } catch {
      setMessage("Нет связи с сервером.");
    } finally {
      setBusy(false);
    }
  }
  return (
    <form className={s.form} method="post" onSubmit={submit}>
      <label>
        Текущий пароль
        <input
          name="current"
          type="password"
          autoComplete="current-password"
          required
        />
      </label>
      <label>
        Новый пароль
        <input
          name="password"
          type="password"
          autoComplete="new-password"
          minLength={10}
          maxLength={128}
          required
        />
      </label>
      <label>
        Повторите новый пароль
        <input
          name="confirm"
          type="password"
          autoComplete="new-password"
          minLength={10}
          maxLength={128}
          required
        />
      </label>
      <p role="status">{message}</p>
      <button className={s.gold} disabled={busy}>
        {busy ? "Сохранение…" : "Изменить пароль"}
      </button>
    </form>
  );
}
