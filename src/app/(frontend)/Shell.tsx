"use client";
import { useState, type ReactNode } from "react";
import { usePathname } from "next/navigation";
import s from "./archive.module.css";
import type { User } from "@/payload-types";
import { SearchDialog } from "./SearchDialog";
import { StaleBuildGuard } from "@/components/StaleBuildGuard";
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
  // v0.6.16: «Миры» в шапке видны всегда, в том числе в кабинете (каталог убран из боковой
  // панели). Ссылки «Обновления» в меню больше нет, «О проекте» ведёт на отдельную страницу.
  const links = (
    <>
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
      <a href="/about" aria-current={path === "/about" ? "page" : undefined}>
        О проекте
      </a>
      {viewer && !inCabinet && (
        <a href="/workspace">Кабинет</a>
      )}
    </>
  );
  return (
    <div
      className={`${s.root} ${s.siteShell}`}
      onKeyDown={(e) => {
        if (e.key === "Escape") toggle(false);
      }}
    >
      <header className={s.top}>
        {brand}
        <nav aria-label="Основное меню">{links}</nav>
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
                    <><a href="/workspace/manage">Управление архивом</a><a href="/admin">Админ-панель ↗</a></>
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
      <StaleBuildGuard />
      <footer>
        {brand}© 2026
      </footer>
    </div>
  );
}
