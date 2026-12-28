import { session } from "../session";
import type { Where } from "payload";
import { canProposeIn, proposableWorldIds } from "@/lib/proposals";
import styles from "./worlds.module.css";
import { WorldMeta } from "./WorldMeta";
import archive from "../archive.module.css";

export const metadata = { title: "Миры архива · Маяк Междумирья" };
export const dynamic = "force-dynamic";

export default async function Worlds({
  searchParams,
}: {
  searchParams: Promise<{
    q?: string | string[];
    status?: string | string[];
    sort?: string | string[];
    page?: string | string[];
  }>;
}) {
  const query = await searchParams;
  const q = typeof query.q === "string" ? query.q.trim().slice(0, 100) : "";
  const status =
    query.status === "active" || query.status === "development"
      ? query.status
      : "";
  const sort = query.sort === "recent" ? "recent" : "name";
  const page =
    typeof query.page === "string" && /^[1-9]\d{0,3}$/.test(query.page)
      ? Number(query.page)
      : 1;
  const conditions: Where[] = [{ _status: { equals: "published" } }];
  if (status) conditions.push({ worldStatus: { equals: status } });
  if (q)
    conditions.push({
      or: [
        { name: { contains: q } },
        { genre: { contains: q } },
        { system: { contains: q } },
      ],
    });
  const { payload, user } = await session();
  // v0.6.16: Мастер и выше видят на карточке мира кнопку «Добавить запись».
  const proposable = await proposableWorldIds(payload, user);
  const result = await payload.find({
    collection: "worlds",
    overrideAccess: false,
    user,
    draft: false,
    where: { and: conditions },
    sort: sort === "recent" ? ["-updatedAt", "id"] : ["name", "id"],
    depth: 1,
    limit: 12,
    page,
    select: {
      name: true,
      slug: true,
      summary: true,
      genre: true,
      system: true,
      cover: true,
      worldStatus: true,
    },
  });
  const pageLink = (n: number) =>
    "/worlds?" + new URLSearchParams({ q, status, sort, page: String(n) });

  return (
    <main className={styles.main}>
      <div className={styles.crumb}>
        <a href="/">Главная</a> / Миры
      </div>
      <section className={styles.banner}>
        <h1>Миры архива</h1>
      </section>
      <form className={styles.filters} action="/worlds" method="get">
        <label>
          Поиск
          <input
            type="search"
            name="q"
            defaultValue={q}
            maxLength={100}
            placeholder="Название, жанр или система"
          />
        </label>
        <label>
          Статус
          <select name="status" defaultValue={status}>
            <option value="">Все миры</option>
            <option value="active">Активные</option>
            <option value="development">В разработке</option>
          </select>
        </label>
        <label>
          Сортировка
          <select name="sort" defaultValue={sort}>
            <option value="name">По названию</option>
            <option value="recent">Недавно обновлённые</option>
          </select>
        </label>
        <button className={archive.gold}>Применить</button>
        {(q || status || sort !== "name") && <a href="/worlds">Сбросить</a>}
      </form>
      <div className={styles.cards}>
        {result.docs.map((world) => {
          const href = "/worlds/" + encodeURIComponent(world.slug);
          return (
          <article key={world.id} className={styles.card}>
            {/* v0.6.26: клик по обложке открывает мир, как и клик по названию. */}
            <a className={styles.cover} href={href} tabIndex={-1} aria-hidden="true">
              {typeof world.cover === "object" && world.cover?.url && (
                <img src={world.cover.url} alt="" loading="lazy" />
              )}
            </a>
            <div className={styles.cardBody}>
              <WorldMeta genre={world.genre} system={world.system} />
              <h2>
                <a href={href}>{world.name}</a>
              </h2>
              {world.summary && <p>{world.summary}</p>}
              <span className={styles.status}>
                {world.worldStatus === "active" ? "Активен" : "В разработке"}
              </span>
              {canProposeIn(proposable, world.id) && (
                <a
                  className={styles.addRecord}
                  href={`/workspace/create?world=${world.id}`}
                >
                  ＋ Добавить запись
                </a>
              )}
            </div>
          </article>
          );
        })}
      </div>
      {!result.docs.length && (
        <p className={styles.empty}>
          {q || status
            ? "По этим условиям миры не найдены."
            : "На этой странице пока нет миров."}{" "}
          {page > 1 && <a href={pageLink(1)}>К первой странице</a>}
        </p>
      )}
      {result.docs.length > 0 && result.totalPages > 1 && (
        <nav aria-label="Страницы каталога" className={styles.pages}>
          {result.hasPrevPage && <a href={pageLink(page - 1)}>← Назад</a>}
          <span>
            {page} / {result.totalPages}
          </span>
          {result.hasNextPage && <a href={pageLink(page + 1)}>Далее →</a>}
        </nav>
      )}
    </main>
  );
}
