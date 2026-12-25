import { redirect } from "next/navigation";
import { atLeast } from "@/access";
import { entityType } from "@/lib/entities";
import { CABINET } from "@/lib/cabinet";
import { session } from "../../../../session";
import s from "../../workspace.module.css";
import { Crumbs, PageHead, Tabs } from "../../../_ui/parts";

export const metadata = {
  title: "Доступы · Полученные · Маяк Междумирья",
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
      <Crumbs />
      <PageHead
        title="Доступы · Полученные"
        lead="Материалы, которые вам открыли Куратор мира, Мастер, Администратор или Хранитель. Доступы бессрочны и действуют, пока выдачу не отзовут."
      />
      <Tabs
        label="Доступы"
        items={[
          { href: CABINET.received, label: "Полученные", current: true },
          ...(atLeast(user, "gm")
            ? [{ href: CABINET.openings, label: "Выданные" }]
            : []),
        ]}
      />

      <section className={s.panel} aria-labelledby="access-instruction">
        <h2 id="access-instruction">Инструкция: как работают Доступы</h2>
        <p>
          Доступ — это набор материалов мира, который команда мира открывает вам лично:
          записи канона и скрытые фрагменты их текста.
        </p>
        <ul>
          <li>Полученные доступы собраны на этой странице. Открытые записи читаются в энциклопедии мира, а скрытые фрагменты видны прямо в тексте записи.</li>
          <li>Доступы бессрочны: они действуют, пока команда мира не отзовёт выдачу.</li>
          <li>Выдать или отозвать доступ может Куратор или Мастер мира — напишите им, если доступ нужен или больше не актуален.</li>
        </ul>
      </section>

          {!openings.length && (
            <section className={s.panel}>
              <h2>Доступов пока нет</h2>
              <p>
                Когда команда мира выдаст вам доступ, его материалы появятся
                здесь: записи канона станут доступны в энциклопедии мира, а
                закрытые фрагменты — в тексте.
              </p>
              <div className={s.links}>
                <a href={CABINET.catalog}>Каталог миров</a>
              </div>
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
                  <a href={`${base}?tab=encyclopedia`}>Энциклопедия мира</a>
                  {world && <a href={base}>Обзор мира</a>}
                </div>
              </article>
            );
          })}
    </main>
  );
}
