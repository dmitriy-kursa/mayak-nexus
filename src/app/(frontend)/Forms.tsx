"use client";
import { useState, type FormEvent } from "react";
import s from "./archive.module.css";
import { roles } from "./Shell";
import type { User } from "@/payload-types";
type Profile = Pick<User, "id" | "displayName" | "bio" | "role">;
export function Form({
  signup = false,
  profile,
}: {
  signup?: boolean;
  profile?: Profile;
}) {
  const [busy, setBusy] = useState(false),
    [error, fail] = useState(""),
    [show, reveal] = useState(false);
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (busy) return;
    const data = new FormData(e.currentTarget),
      text = (k: string) => String(data.get(k) ?? "");
    const email = text("email").trim(),
      password = text("password"),
      displayName = text("displayName").trim();
    if ((profile || signup) && !displayName)
      return fail("Укажите имя в архиве.");
    if (signup && password !== text("confirm"))
      return fail("Пароли не совпадают.");
    const send = (path: string, body: object, method = "POST") =>
      fetch("/api/users" + path, {
        method,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
    setBusy(true);
    fail("");
    let created = false;
    try {
      if (profile) {
        const res = await send(
          "/" + profile.id + "?depth=0",
          { displayName, bio: text("bio").trim() },
          "PATCH",
        );
        if (!res.ok)
          return fail(
            "Не удалось сохранить изменения. Проверьте, что вы вошли в аккаунт.",
          );
        return location.replace("/profile?saved=1");
      }
      if (signup) {
        const res = await send("", { email, password, displayName });
        if (!res.ok)
          return fail(
            "Не удалось зарегистрироваться. Проверьте данные или войдите, если аккаунт уже есть.",
          );
        created = true;
      }
      const res = await send("/login", { email, password });
      if (!res.ok)
        return fail(
          created
            ? "Аккаунт создан. Перейдите ко входу."
            : "Не удалось войти. Проверьте почту и пароль или повторите позже.",
        );
      const next = new URLSearchParams(location.search).get("next");
      location.replace(
        next &&
          [
            "/",
            "/worlds",
            "/#worlds",
            "/about",
            "/#about",
            "/worlds/",
            "/profile",
            "/workspace",
            "/review",
          ].includes(next)
          ? next
          : "/profile",
      );
    } catch {
      fail(
        created
          ? "Аккаунт создан. Перейдите ко входу."
          : "Нет связи с сервером. Проверьте подключение.",
      );
    } finally {
      setBusy(false);
    }
  }
  return (
    <form className={s.form} onSubmit={submit}>
      {(signup || profile) && (
        <label>
          Имя в архиве *
          <input
            name="displayName"
            required
            defaultValue={profile?.displayName}
            placeholder="Например, Анна Рей"
            autoComplete="nickname"
            maxLength={80}
          />
        </label>
      )}
      {profile ? (
        <>
          <small>{roles[profile.role]}</small>
          <label>
            О себе
            <textarea name="bio" rows={5} defaultValue={profile.bio ?? ""} />
          </label>
        </>
      ) : (
        <>
          <label>
            Электронная почта *
            <input
              name="email"
              type="email"
              autoComplete="username"
              placeholder="name@example.com"
              required
            />
          </label>
          <label>
            Пароль *
            <input
              name="password"
              required
              type={show ? "text" : "password"}
              autoComplete={signup ? "new-password" : "current-password"}
              placeholder={signup ? "Придумайте пароль" : "Введите пароль"}
            />
          </label>
          {signup && (
            <label>
              Повторите пароль *
              <input
                name="confirm"
                type={show ? "text" : "password"}
                autoComplete="new-password"
                required
              />
            </label>
          )}
          <button
            type="button"
            aria-pressed={show}
            onClick={() => reveal(!show)}
          >
            {show ? "Скрыть пароль" : "Показать пароль"}
          </button>
        </>
      )}
      {error && <div role="alert">{error}</div>}
      <button disabled={busy} className={s.gold}>
        {busy
          ? "Подождите…"
          : profile
            ? "Сохранить изменения"
            : signup
              ? "Создать аккаунт　↗"
              : "Войти в архив　↗"}
      </button>
      {!profile && (
        <a className={s.outline} href={signup ? "/login" : "/register"}>
          {signup ? "Уже есть аккаунт? Войти" : "Нет аккаунта? Регистрация"}
        </a>
      )}
    </form>
  );
}
