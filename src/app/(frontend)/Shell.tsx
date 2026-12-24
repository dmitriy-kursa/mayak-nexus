"use client";
import { useState, type ReactNode } from "react";
import { usePathname } from "next/navigation";
import s from "./archive.module.css";
import type { User } from "@/payload-types";
import { SearchDialog } from "./SearchDialog";
export const roles = {
  initiate: "Посвящённый",
  gm: "Мастер",
  curator: "Куратор",
  admin: "Администратор",
  lorekeeper: "Хранитель",
};
export function Shell({
  viewer,
  children,
}: {
  viewer: { name: string; role: User["role"] } | null;
  children: ReactNode;
}) {
  const [menu, toggle] = useState(false),
    [error, setError] = useState(false);
  const path = usePathname();
  async function logout() {
    try {
      if ((await fetch("/api/users/logout", { method: "POST" })).ok)
        return location.replace("/");
    } catch {}
    setError(true);
  }
  const brand = (
    <a href="/" className={s.brand}>
      <img src="/images/branding/logo.png" alt="" />
      Маяк Междумирья
    </a>
  );
  const inCabinet = ["/workspace", "/review", "/profile"].some(
    (start) => path === start || path.startsWith(start + "/"),
  );
  // В кабинете «Миры» и «Кабинет» уже есть в боковой панели («Каталог миров» и
  // «Рабочий стол») — второй раз их не показываем ни в шапке, ни в подвале (UI-04).
  const links = (
    <>
      {!inCabinet && (
        <a
          href="/worlds"
          aria-current={
            path === "/worlds" || path.startsWith("/worlds/")
              ? "page"
              : undefined
          }
        >
          Миры
        </a>
      )}
      <a href="/worlds?sort=recent">Обновления</a>
      <a href="/#about">О проекте</a>
      {viewer && !inCabinet && (
        <a href="/workspace">Кабинет</a>
      )}
    </>
  );
  return (
    <div
      className={s.root}
      onKeyDown={(e) => {
        if (e.key === "Escape") toggle(false);
      }}
    >
      <header className={s.top}>
        {brand}
        <nav>{links}</nav>
        <SearchDialog />
        <div
          className={s.account}
          onBlur={(e) => {
            if (!e.currentTarget.contains(e.relatedTarget)) toggle(false);
          }}
        >
          {!viewer && (
            <a className={s.desktop} href="/login?next=/">
              Войти　↗
            </a>
          )}
          <button
            className={!viewer ? s.mobile : undefined}
            aria-expanded={menu}
            aria-label="Меню"
            onClick={() => toggle(!menu)}
          >
            <span className={s.mobile}>{menu ? "✕" : "☰"}</span>
            {viewer && <b className={s.desktop}>{viewer.name} ﹀</b>}
          </button>
          {menu && (
            <div className={s.drop} onClick={() => toggle(false)}>
              <div className={s.mobile}>{links}</div>
              {viewer ? (
                <>
                  <small>{roles[viewer.role]}</small>
                  <a
                    aria-current={
                      path.startsWith("/profile") ? "page" : undefined
                    }
                    href="/profile"
                  >
                    Профиль
                  </a>
                  {["admin", "lorekeeper"].includes(viewer.role) && (
                    <a href="/admin">Админ-панель ↗</a>
                  )}
                  <button onClick={logout}>Выйти</button>
                </>
              ) : (
                <>
                  <a href="/login?next=/">Войти</a>
                  <a href="/register">Регистрация</a>
                </>
              )}
            </div>
          )}
        </div>
      </header>
      {error && <p role="alert">Не удалось выйти. Попробуйте ещё раз.</p>}
      {children}
      <footer>
        {brand}© 2026
      </footer>
    </div>
  );
}
