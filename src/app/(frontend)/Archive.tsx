"use client";
import { useState, useRef, type CSSProperties, type FormEvent } from "react";
import styles from "./archive.module.css";

const titles = {
  initiate: "Посвящённый",
  gm: "Мастер",
  curator: "Куратор",
  admin: "Администратор",
  lorekeeper: "Хранитель",
};
type World = {
  date: string;
  id: string;
  name: string;
  genre: string;
  system: string;
  active: boolean;
  cover: string;
  summary: string;
  featured: boolean;
};
type Props = {
  hero: string;
  worlds: World[];
  viewer: { name: string; role: keyof typeof titles } | null;
};

function Account({ register }: { register: boolean }) {
  const [signup, setSignup] = useState(register);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (busy) return;
    const form = new FormData(e.currentTarget);
    const email = String(form.get("email")).trim();
    const password = String(form.get("password"));
    const displayName = String(form.get("displayName") || "").trim();
    const post = (path: string, data: object) =>
      fetch("/api/users" + path, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(data),
        credentials: "same-origin",
      });
    setBusy(true);
    setError("");
    let created = false;
    try {
      if (signup) {
        if (!displayName) return setError("Укажи имя в архиве.");
        const res = await post("", { email, password, displayName });
        if (!res.ok)
          return setError(
            "Не удалось зарегистрироваться. Проверь данные или попробуй войти.",
          );
        created = true;
        setSignup(false);
      }
      const login = await post("/login", { email, password });
      if (login.ok) window.location.reload();
      else
        setError(
          created
            ? "Аккаунт создан. Теперь войди."
            : "Не удалось войти. Проверь почту и пароль.",
        );
    } catch {
      setError(
        created
          ? "Аккаунт создан. Попробуй войти."
          : "Нет связи с сервером. Попробуй ещё раз.",
      );
    } finally {
      setBusy(false);
    }
  }
  return (
    <section id="account" className={styles.panel}>
      <div>
        <small>02 / УЧЁТНАЯ ЗАПИСЬ</small>
        <h2>{signup ? "Регистрация" : "Вход в архив"}</h2>
        <p>
          {signup
            ? "После регистрации ты станешь Посвящённым. Доступ к закрытым материалам выдаётся отдельно для каждого мира."
            : "Войди с почтой и паролем от своей учётной записи Маяка."}
        </p>
        <button
          disabled={busy}
          onClick={() => {
            setSignup(!signup);
            setError("");
          }}
        >
          {signup ? "Уже есть аккаунт? Войти" : "Зарегистрироваться →"}
        </button>
      </div>
      <form onSubmit={submit}>
        {signup && (
          <label>
            Имя в архиве
            <input
              name="displayName"
              required
              maxLength={80}
              autoComplete="nickname"
            />
          </label>
        )}
        <label>
          Электронная почта
          <input name="email" type="email" autoComplete="email" required />
        </label>
        <label>
          Пароль
          <input
            name="password"
            type="password"
            minLength={signup ? 10 : undefined}
            autoComplete={signup ? "new-password" : "current-password"}
            required
          />
        </label>
        {signup && <span>Не менее 10 символов</span>}
        {error && <p role="alert">{error}</p>}
        <button className={styles.gold} disabled={busy}>
          {busy ? "Подожди…" : signup ? "Создать аккаунт" : "Войти"}
        </button>
      </form>
    </section>
  );
}

export function Archive({ hero, worlds, viewer }: Props) {
  const [q, setQ] = useState(""),
    [active, setActive] = useState(false),
    [all, setAll] = useState(false),
    [logo, setLogo] = useState(true);
  const [panel, show] = useState<World | "login" | "register" | null>(null);
  const modal = useRef<HTMLDialogElement>(null);
  const staff = viewer && ["admin", "lorekeeper"].includes(viewer.role);
  const open = (item: NonNullable<typeof panel>) => {
    show(item);
    modal.current?.showModal();
  };
  const hits = worlds.filter(
    (w) =>
      (!active || w.active) &&
      [w.name, w.genre, w.system, w.summary]
        .join(" ")
        .toLowerCase()
        .includes(q.trim().toLowerCase()),
  );
  const featured = worlds.filter((w) => w.featured);
  const visible = all
    ? hits
    : (featured.length ? featured : worlds).slice(0, 3);
  const latest = [...worlds]
    .sort((a, b) => Date.parse(b.date) - Date.parse(a.date))
    .slice(0, 3);
  const brand = (
    <a className={styles.brand} href="#top">
      {logo ? (
        <img
          src="/images/branding/logo.png"
          alt=""
          onError={() => setLogo(false)}
        />
      ) : (
        <b>✷</b>
      )}
      Маяк Междумирья
    </a>
  );
  async function logout() {
    try {
      if ((await fetch("/api/users/logout", { method: "POST" })).ok)
        return location.reload();
    } catch {}
    alert("Не удалось выйти. Попробуй снова.");
  }
  return (
    <div
      id="top"
      style={{ "--hero": `url(${hero})` } as CSSProperties}
      className={styles.root}
    >
      <header>
        {brand}
        <nav>
          <a href="#worlds">Миры</a>
          <a href="#updates">Хроники</a>
          <a href="#about">О проекте</a>
          {staff && <a href="/admin">Управление</a>}
        </nav>
        {viewer ? (
          <div>
            <span>
              {viewer.name} · {titles[viewer.role]}　
            </span>
            <button onClick={logout}>Выйти</button>
          </div>
        ) : (
          <button onClick={() => open("login")}>Войти　↗</button>
        )}
      </header>
      <main>
        <section className={styles.hero}>
          <small>✦　 Живой архив настольных ролевых игр</small>
          <h1>
            Маяк
            <br />
            Междумирья
          </h1>
          <h3>
            Миры, которые помнят
            <br />
            свои истории
          </h3>
          <p>
            Исследуйте авторскую мультивселенную, ведите игры по любой системе и
            добавляйте свои истории в общий лор.
          </p>
          <div className={styles.row}>
            <a className={styles.gold} href="#worlds">
              Исследовать миры　↗
            </a>
            {!viewer ? (
              <button
                className={styles.outline}
                onClick={() => open("register")}
              >
                Регистрация
              </button>
            ) : staff ? (
              <a
                className={styles.outline}
                href="/admin/collections/worlds/create"
              >
                Создать мир
              </a>
            ) : (
              <a className={styles.outline} href="#updates">
                Хроники
              </a>
            )}
          </div>
        </section>
        <section id="worlds" className={styles.block}>
          <div className={styles.row}>
            <div>
              <small>01　/　Картография</small>
              <h2>
                {all
                  ? "Каталог миров"
                  : featured.length || !worlds.length
                    ? "Избранные миры"
                    : "Миры архива"}
              </h2>
            </div>
            <button className={styles.outline} onClick={() => setAll(!all)}>
              {all ? "К подборке ←" : "Весь каталог　↗"}
            </button>
          </div>
          {all && (
            <div className={styles.row}>
              <input
                type="search"
                value={q}
                onChange={(e) => setQ(e.target.value)}
                aria-label="Поиск по мирам"
                placeholder="Название, жанр или система…"
              />
              <button aria-pressed={active} onClick={() => setActive(!active)}>
                Только активные {active ? "✓" : ""}
              </button>
            </div>
          )}
          <div className={styles.grid}>
            {visible.map((w, i) => (
              <article key={w.id}>
                <div
                  style={{ backgroundImage: `url(/mayak-ui/${i % 3}.webp)` }}
                >
                  {w.cover && (
                    <img
                      alt=""
                      src={w.cover}
                      onError={(e) => {
                        e.currentTarget.hidden = true;
                      }}
                    />
                  )}
                </div>
                <section>
                  <small>
                    {String(i + 1).padStart(2, "0")}　/　
                    {w.genre || w.system || "Мир"}
                  </small>
                  <h3>
                    <button onClick={() => open(w)}>{w.name}</button>
                  </h3>
                  <p>{w.summary}</p>
                  <div className={styles.row}>
                    <strong data-active={w.active}>
                      {w.active ? "Активен" : "В разработке"}
                    </strong>
                    ↗
                  </div>
                </section>
              </article>
            ))}
          </div>
          {!visible.length && (
            <p>
              {worlds.length
                ? "По этим условиям миров нет."
                : "Пока нет опубликованных миров."}{" "}
              {staff && (
                <a href="/admin/collections/worlds">Перейти к мирам →</a>
              )}
            </p>
          )}
        </section>
        <section id="updates" className={styles.block}>
          <small>02　/　Хроники архива</small>
          <h2>Последние обновления</h2>
          {latest.map((w) => (
            <button className={styles.news} key={w.id} onClick={() => open(w)}>
              <time>
                {new Date(w.date).toLocaleDateString("ru-RU", {
                  timeZone: "UTC",
                })}
              </time>
              {w.name}
              <small>Мир</small>
            </button>
          ))}
          {!latest.length && (
            <p>Здесь появятся изменения опубликованных миров.</p>
          )}
          <section id="about" className={styles.cta}>
            <small>03　/　О проекте</small>
            <h2>Оставьте след в мультивселенной</h2>
            <p>
              «Маяк Междумирья» — общий архив НРИ-клуба «Маяк». Мастера
              предлагают истории, кураторы проверяют их, а хранители канона
              решают, что войдёт в летопись мира.
            </p>
            {!viewer ? (
              <button className={styles.gold} onClick={() => open("register")}>
                Зарегистрироваться　↗
              </button>
            ) : staff ? (
              <a
                className={styles.gold}
                href="/admin/collections/entities/create"
              >
                Создать запись　↗
              </a>
            ) : (
              <a className={styles.gold} href="#worlds">
                К мирам ↑
              </a>
            )}
          </section>
        </section>
      </main>
      <footer>
        {brand}
        <nav>
          <a href="#worlds">Миры</a>
          <a href="#updates">Хроники</a>
          <a href="#about">О проекте</a>
        </nav>
        © 2026
      </footer>
      <dialog
        aria-label="Маяк Междумирья"
        ref={modal}
        onClose={() => show(null)}
      >
        <button
          className={styles.close}
          aria-label="Закрыть"
          onClick={() => modal.current?.close()}
        >
          ×
        </button>
        {panel &&
          (typeof panel === "string" ? (
            <Account register={panel === "register"} />
          ) : (
            <>
              <small>
                {panel.genre}　{panel.system}
              </small>
              <h2>{panel.name}</h2>
              <p>{panel.summary}</p>
              {staff && (
                <a href={"/admin/collections/worlds/" + panel.id}>
                  Редактировать →
                </a>
              )}
            </>
          ))}
      </dialog>
    </div>
  );
}
