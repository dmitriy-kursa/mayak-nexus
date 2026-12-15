"use client";
import { useState, useRef, type CSSProperties } from "react";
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

export function Archive({ hero, worlds, viewer }: Props) {
  const [q, setQ] = useState(""),
    [active, setActive] = useState(false),
    [all, setAll] = useState(false);
  const [panel, show] = useState<World | null>(null);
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
  return (
    <div
      id="top"
      style={{ "--hero": `url(${hero})` } as CSSProperties}
      className={styles.root}
    >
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
                onClick={() => location.assign("/register")}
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
              <button className={styles.gold} onClick={() => location.assign("/register")}>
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
          }
      </dialog>
    </div>
  );
}