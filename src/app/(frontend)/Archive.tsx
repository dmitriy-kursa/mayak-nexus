"use client";
import { type CSSProperties } from "react";
import styles from "./archive.module.css";
import { Carousel } from "./Carousel";

const titles = {
  initiate: "Посвящённый",
  gm: "Мастер",
  curator: "Куратор",
  admin: "Администратор",
  lorekeeper: "Хранитель",
};
type World = {
  id: string;
  slug: string;
  name: string;
  genre: string;
  system: string;
  active: boolean;
  cover: string;
  summary: string;
  featured: boolean;
};
/** Карточка «Новых записей» (v0.6.16): последняя канонизированная запись любого мира. */
export type HomeRecord = {
  id: number;
  name: string;
  href: string;
  worldName: string;
  typeLabel: string;
  summary: string;
  image: string;
  updatedAt: string;
  date: string;
  /** Кнопка правки: «Предложить изменение» для Мастера и «Редактировать» для Администратора. */
  editHref: string;
  editLabel: string;
};
/** Строка «Последних изменений в каноне»: когда · мир · запись · кто изменил. */
export type HomeChange = {
  key: string;
  at: string;
  date: string;
  worldName: string;
  recordName: string;
  recordHref: string;
  by: string;
};
type Props = {
  hero: string;
  worlds: World[];
  viewer: { name: string; role: keyof typeof titles } | null;
  records: HomeRecord[];
  changes: HomeChange[];
};

export function Archive({ hero, worlds, viewer, records, changes }: Props) {
  const staff = viewer && ["admin", "lorekeeper"].includes(viewer.role);
  const featured = worlds.filter((w) => w.featured);
  const visible = (featured.length ? featured : worlds).slice(0, 3);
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
            Междумирье
          </h1>
          <p className={styles.tagline}>
            Миры, которые помнят
            <br />
            свои истории
          </p>
          <p>
            Исследуйте авторскую мультивселенную, ведите игры по любой системе и
            добавляйте свои истории в общий лор.
          </p>
          <div className={styles.row}>
            <a className={styles.gold} href="/worlds">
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
              <a className={styles.outline} href="#new">
                Обновления
              </a>
            )}
          </div>
        </section>
        <section id="worlds" className={styles.block}>
          <div className={styles.row}>
            <div>
              <small>01　/　Картография</small>
              <h2>{featured.length ? "Избранные миры" : "Миры архива"}</h2>
            </div>
            <a className={styles.outline} href="/worlds">Весь каталог ↗</a>
          </div>
          <div className={styles.grid}>
            {visible.map((w, i) => {
              const href = "/worlds/" + encodeURIComponent(w.slug);
              return (
              <article key={w.id}>
                {/* v0.6.26: обложка — отдельная ссылка, клик по картинке ведёт в мир. */}
                <a
                  className={styles.coverLink}
                  href={href}
                  tabIndex={-1}
                  aria-hidden="true"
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
                </a>
                <section>
                  <small className={styles.cardMeta}>
                    <span className={styles.cardNum}>
                      {String(i + 1).padStart(2, "0")}
                    </span>
                    {w.genre && (
                      <span className={styles.cardMetaItem}>
                        <span className={styles.cardMetaKey}>Жанр</span>
                        {w.genre}
                      </span>
                    )}
                    {w.system && (
                      <span className={styles.cardMetaItem}>
                        <span className={styles.cardMetaKey}>Система</span>
                        {w.system}
                      </span>
                    )}
                    {!w.genre && !w.system && (
                      <span className={styles.cardMetaItem}>Мир</span>
                    )}
                  </small>
                  <h3>
                    <a href={href}>{w.name}</a>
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
              );
            })}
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
        <section id="new" className={styles.block}>
          <div className={styles.row}>
            <div>
              <small>02　/　Новые записи</small>
              <h2>Новые записи</h2>
            </div>
            <a className={styles.outline} href="/worlds">Все миры ↗</a>
          </div>
          {records.length ? (
            <Carousel label="Новые записи">
              {records.map((r) => (
                <article className={styles.rec} data-slide key={r.id}>
                  {/* v0.6.26: обложка — ссылка; вся карточка тоже кликабельна (::after заголовка). */}
                  <a
                    className={styles.recCoverLink}
                    href={r.href}
                    tabIndex={-1}
                    aria-hidden="true"
                  >
                    <div className={styles.recCover} data-tone={r.id % 4}>
                      {r.image ? (
                        <img
                          alt=""
                          loading="lazy"
                          src={r.image}
                          onError={(e) => {
                            e.currentTarget.hidden = true;
                          }}
                        />
                      ) : null}
                    </div>
                  </a>
                  <section>
                    <small className={styles.cardMeta}>
                      <span className={styles.cardMetaItem}>{r.worldName}</span>
                      {r.typeLabel && (
                        <span className={styles.cardMetaItem}>{r.typeLabel}</span>
                      )}
                    </small>
                    <h3>
                      <a href={r.href}>{r.name}</a>
                    </h3>
                    {r.summary && <p>{r.summary}</p>}
                    <div className={styles.recFoot}>
                      <time dateTime={r.updatedAt}>{r.date}</time>
                      {r.editHref && (
                        <a className={styles.recEdit} href={r.editHref}>
                          {r.editLabel}
                        </a>
                      )}
                    </div>
                  </section>
                </article>
              ))}
            </Carousel>
          ) : (
            <p>Пока нет канонизированных записей.</p>
          )}
        </section>
        <section id="changes" className={styles.block}>
          <div className={styles.row}>
            <div>
              <small>03　/　Летопись канона</small>
              <h2>Последние изменения</h2>
            </div>
            <a className={styles.outline} href="/worlds">Все миры ↗</a>
          </div>
          {changes.length ? (
            <Carousel label="Последние изменения в каноне">
              {changes.map((c) => (
                <article className={styles.chg} data-slide key={c.key}>
                  <p className={styles.chgLine}>
                    <time dateTime={c.at}>{c.date}</time>
                    <span aria-hidden="true">·</span>
                    <span>{c.worldName}</span>
                    <span aria-hidden="true">·</span>
                    {c.recordHref ? (
                      <a href={c.recordHref}>{c.recordName}</a>
                    ) : (
                      <span>{c.recordName}</span>
                    )}
                    <span aria-hidden="true">·</span>
                    <span>{c.by || "—"}</span>
                  </p>
                </article>
              ))}
            </Carousel>
          ) : (
            <p>Пока в каноне ничего не менялось.</p>
          )}
        </section>
      </main>
    </div>
  );
}
