import { redirect } from "next/navigation";
import { atLeast } from "@/access";
import { entityType } from "@/lib/entities";
import { session } from "../../../session";
import s from "../../workspace.module.css";

export const metadata = {
  title: "Мои открытия · Маяк Междумирья",
  robots: { index: false },
};
export const dynamic = "force-dynamic";

const idOf = (value: unknown): number => {
  const id = Number(
    typeof value === "object" && value ? (value as { id?: unknown }).id : value,
  );
  return Number.isSafeInteger(id) ? id : 0;
};

const dateLabel = (value: string) =>
  new Date(value).toLocaleDateString("ru-RU", {
    timeZone: "UTC",
    day: "numeric",
    month: "long",
    year: "numeric",
  });

export default async function ReceivedOpenings() {
  const { payload, user } = await session();
  if (!user) redirect("/login?next=/workspace/openings/received");

  const grants = (
    await payload.find({
      collection: "grants",
      user,
      overrideAccess: false,
      depth: 0,
      limit: 0,
      pagination: false,
      sort: "-createdAt",
      where: {
        and: [{ user: { equals: user.id } }, { revoked: { not_equals: true } }],
      },
      select: { opening: true, createdAt: true, revoked: true },
    })
  ).docs as any[];

  const openingIds = [
    ...new Set(grants.map((grant) => idOf(grant.opening)).filter((id) => id > 0)),
  ];
  const openingDocs = openingIds.length
    ? ((
        await payload.find({
          collection: "openings",
          user,
          overrideAccess: false,
          depth: 0,
          limit: 0,
          pagination: false,
          where: { id: { in: openingIds } },
          select: { name: true, world: true, entities: true, fragments: true },
        })
      ).docs as any[])
    : [];
  const openingById = new Map<number, any>(
    openingDocs.map((opening) => [Number(opening.id), opening]),
  );

  const openings = grants
    .map((grant) => ({
      grant,
      opening: openingById.get(idOf(grant.opening)) ?? null,
    }))
    .filter((row) => row.opening);

  const worldIds = [
    ...new Set(
      openings.map((row) => idOf(row.opening.world)).filter((id) => id > 0),
    ),
  ];
  const worlds = worldIds.length
    ? ((
        await payload.find({
          collection: "worlds",
          user,
          overrideAccess: false,
          draft: false,
          depth: 0,
          limit: 0,
          pagination: false,
          where: { id: { in: worldIds } },
          select: { name: true, slug: true },
        })
      ).docs as any[])
    : [];
  const worldById = new Map<number, any>(worlds.map((w) => [Number(w.id), w]));

  const entityIds = [
    ...new Set(
      openings.flatMap((row) =>
        (row.opening.entities ?? [])
          .map((ref: unknown) => idOf(ref))
          .filter((id: number) => id > 0),
      ),
    ),
  ];
  const entities = entityIds.length
    ? ((
        await payload.find({
          collection: "entities",
          user,
          overrideAccess: false,
          draft: false,
          depth: 0,
          limit: 0,
          pagination: false,
          where: { id: { in: entityIds } },
          select: { name: true, slug: true, type: true, world: true },
        })
      ).docs as any[])
    : [];
  const entityById = new Map<number, any>(
    entities.map((entity) => [Number(entity.id), entity]),
  );

  return (
    <main className={s.main}>
      <div className={s.crumb}>
        <a href="/profile">Мой кабинет</a>　/　
        <a href="/workspace">Рабочее пространство</a>　/　Мои открытия
      </div>
      <header className={s.hero}>
        <small>Архив Междумирья</small>
        <h1>Мои открытия</h1>
        <p>
          Материалы, которые вам открыли Куратор мира, Мастер, Администратор или
          Хранитель. Открытия бессрочны и действуют, пока выдачу не отзовут.
        </p>
      </header>

      <div className={s.grid}>
        <aside>
          <small>Рабочее пространство</small>
          <a href="/workspace">Мои миры</a>
          {atLeast(user, "gm") && <a href="/workspace/openings">Открытия</a>}
          <a href="/workspace/openings/received" aria-current="page">
            Мои открытия
          </a>
          {atLeast(user, "curator") && (
            <a href="/workspace/curator">Управление миром</a>
          )}
          <a href="/worlds">Каталог миров ↗</a>
        </aside>
        <div>
          {!openings.length && (
            <section className={s.panel}>
              <h2>Открытий пока нет</h2>
              <p>
                Когда команда мира выдаст вам открытие, его материалы появятся
                здесь: записи канона станут доступны в энциклопедии мира, а
                закрытые фрагменты — в тексте.
              </p>
              <a href="/worlds">Каталог миров →</a>
            </section>
          )}

          {openings.map(({ grant, opening }) => {
            const world = worldById.get(idOf(opening.world));
            const slug = world?.slug ?? "";
            const base = `/worlds/${encodeURIComponent(slug)}`;
            const items: number[] = (opening.entities ?? [])
              .map((ref: unknown) => idOf(ref))
              .filter((id: number) => id > 0);
            const fragments: any[] = opening.fragments ?? [];
            return (
              <article key={grant.id} className={s.panel}>
                <small>
                  {world?.name ?? "Мир архива"} · выдано{" "}
                  {dateLabel(grant.createdAt)}
                </small>
                <h2>{opening.name}</h2>
                {items.length > 0 && (
                  <ul className={s.queue}>
                    {items.map((id) => {
                      const entity = entityById.get(id);
                      const info = entityType(entity?.type);
                      return (
                        <li key={`e${id}`}>
                          <div className={s.line}>
                            <span>
                              <b aria-hidden="true">{info?.glyph}</b>{" "}
                              {entity?.slug ? (
                                <a
                                  href={`${base}/${encodeURIComponent(entity.slug)}`}
                                >
                                  {entity.name}
                                </a>
                              ) : (
                                (entity?.name ?? `Запись №${id}`)
                              )}
                            </span>
                            <small>{info?.singular ?? "Запись"}</small>
                          </div>
                        </li>
                      );
                    })}
                  </ul>
                )}
                {fragments.length > 0 && (
                  <div className={s.chips}>
                    {fragments.map((row: any) => {
                      const target = idOf(row.entity);
                      const entity = target ? entityById.get(target) : null;
                      return (
                        <span key={`f${target}:${row.key}`}>
                          🔒{" "}
                          {target ? (
                            entity?.slug ? (
                              <a
                                href={`${base}/${encodeURIComponent(entity.slug)}`}
                              >
                                {entity.name}
                              </a>
                            ) : (
                              (entity?.name ?? `Запись №${target}`)
                            )
                          ) : (
                            "Описание мира"
                          )}
                          {" · "}
                          {row.key}
                        </span>
                      );
                    })}
                  </div>
                )}
                <div className={s.links}>
                  <a href={`${base}?tab=encyclopedia`}>Энциклопедия мира ↗</a>
                  {world && <a href={base}>Обзор мира ↗</a>}
                </div>
              </article>
            );
          })}
        </div>
      </div>
    </main>
  );
}
