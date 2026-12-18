import { redirect } from "next/navigation";
import { atLeast } from "@/access";
import { parseClosedFragments } from "@/lib/closedFragments";
import { entityType } from "@/lib/entities";
import { duty } from "../team";
import { session } from "../../session";
import {
  createOpening,
  deleteOpening,
  grantOpening,
  revokeGrant,
} from "./actions";
import s from "../workspace.module.css";

export const metadata = {
  title: "Открытия · Маяк Междумирья",
  robots: { index: false },
};
export const dynamic = "force-dynamic";

const messages = {
  created: "Открытие создано. Выдайте его получателям.",
  granted: "Открытие выдано получателю.",
  revoked: "Выдача отозвана — доступ закрыт.",
  deleted: "Открытие удалено.",
} as const;

const errors = {
  invalid: "Проверьте название и получателя.",
  rights: "Для этого действия нужны права команды мира.",
  materials:
    "В открытие входят только доступные вам записи канона этого мира и их закрытые фрагменты. Нужен хотя бы один материал, и каждый фрагмент должен существовать.",
  duplicate: "Открытие уже выдано этому получателю.",
  denied: "Изменения не применены: запись вне ваших миров или уже недоступна.",
} as const;

const roleLabels = {
  initiate: "Посвящённый",
  gm: "Мастер",
  curator: "Куратор",
  admin: "Администратор",
  lorekeeper: "Хранитель",
} as const;

const idOf = (value: unknown): number => {
  const id = Number(
    typeof value === "object" && value ? (value as { id?: unknown }).id : value,
  );
  return Number.isSafeInteger(id) ? id : 0;
};

const snippet = (text: string) =>
  text.length > 70 ? text.slice(0, 70).trimEnd() + "…" : text;

const dateLabel = (value: string) =>
  new Date(value).toLocaleDateString("ru-RU", {
    timeZone: "UTC",
    day: "numeric",
    month: "long",
    year: "numeric",
  });

export default async function OpeningsPage({
  searchParams,
}: {
  searchParams: Promise<{ world?: string; done?: string; error?: string }>;
}) {
  const query = await searchParams;
  const { payload, user } = await session();
  if (!user) redirect("/login?next=/workspace/openings");
  if (!atLeast(user, "gm")) redirect("/workspace/openings/received");

  const admin = atLeast(user, "admin");
  // Состав команды читаем служебно и отбираем миры в JS: поле masters закрыто
  // для фильтрации в where, а мастер мира должен видеть свои открытия.
  const allWorlds = (
    await payload.find({
      collection: "worlds",
      overrideAccess: true,
      draft: false,
      depth: 0,
      pagination: false,
      limit: 0,
      sort: "name",
      where: { _status: { equals: "published" } },
      select: {
        name: true,
        slug: true,
        closedFragments: true,
        curators: true,
        masters: true,
      },
    })
  ).docs as any[];
  const worlds = admin
    ? allWorlds
    : allWorlds.filter((w) => Boolean(duty(user as any, w)));
  const worldIds = worlds.map((w) => Number(w.id));

  const openings = worldIds.length
    ? ((
        await payload.find({
          collection: "openings",
          user,
          overrideAccess: false,
          depth: 0,
          limit: 0,
          pagination: false,
          sort: "-createdAt",
          where: { world: { in: worldIds } },
          select: {
            name: true,
            note: true,
            world: true,
            entities: true,
            fragments: true,
            createdAt: true,
          },
        })
      ).docs as any[])
    : [];

  const grants = worldIds.length
    ? ((
        await payload.find({
          collection: "grants",
          user,
          overrideAccess: false,
          depth: 0,
          limit: 0,
          pagination: false,
          sort: "createdAt",
          where: {
            and: [
              { world: { in: worldIds } },
              { revoked: { not_equals: true } },
            ],
          },
          select: { opening: true, user: true, createdAt: true },
        })
      ).docs as any[])
    : [];

  const candidates = worldIds.length
    ? ((
        await payload.find({
          collection: "entities",
          user,
          overrideAccess: false,
          draft: false,
          depth: 0,
          limit: 0,
          pagination: false,
          sort: "name",
          where: {
            and: [
              { world: { in: worldIds } },
              { stage: { equals: "canon" } },
              { _status: { equals: "published" } },
              { visibility: { not_equals: "owner" } },
            ],
          },
          select: { name: true, type: true, world: true, closedFragments: true },
        })
      ).docs as any[])
    : [];

  const people = (
    await payload.find({
      collection: "users",
      overrideAccess: true,
      depth: 0,
      limit: 0,
      pagination: false,
      sort: "displayName",
      select: { displayName: true, role: true },
    })
  ).docs as any[];

  const entityById = new Map<number, any>(
    candidates.map((e) => [Number(e.id), e]),
  );
  const personById = new Map<number, any>(people.map((p) => [Number(p.id), p]));

  const selected =
    worlds.find((w) => String(w.id) === query.world) ??
    (worlds.length === 1 ? worlds[0] : null);

  const worldOf = (row: any) => idOf(row?.world);

  return (
    <main className={s.main}>
      <div className={s.crumb}>
        <a href="/profile">Мой кабинет</a>　/　
        <a href="/workspace">Рабочее пространство</a>　/　Открытия
      </div>
      <header className={s.hero}>
        <small>Архив Междумирья</small>
        <h1>Открытия</h1>
        <p>
          Открытие — группа материалов мира: записи канона и закрытые фрагменты.
          Выдайте его получателю одним действием. Открытия бессрочны и действуют,
          пока выдачу не отзовут.
        </p>
      </header>

      {typeof query.done === "string" &&
        messages[query.done as keyof typeof messages] && (
          <p className={s.notice} role="status">
            {messages[query.done as keyof typeof messages]}
          </p>
        )}
      {typeof query.error === "string" &&
        errors[query.error as keyof typeof errors] && (
          <p className={s.fail} role="alert">
            {errors[query.error as keyof typeof errors]}
          </p>
        )}

      <div className={s.grid}>
        <aside>
          <small>Рабочее пространство</small>
          <a href="/workspace">Мои миры</a>
          <a href="/workspace/openings" aria-current="page">
            Открытия
          </a>
          <a href="/workspace/openings/received">Мои открытия</a>
          {atLeast(user, "curator") && (
            <a href="/workspace/curator">Управление миром</a>
          )}
          <a href="/worlds">Каталог миров ↗</a>
        </aside>
        <div>
          {worlds.length === 0 && (
            <section className={s.panel}>
              <h2>Управляемых миров пока нет</h2>
              <p>
                Открытия выдаёт команда мира: его Куратор или Мастер, а также
                Администратор и Хранитель. Вам пока не назначен ни один мир.
              </p>
              <a href="/workspace">Мои миры →</a>
            </section>
          )}

          {worlds.length > 1 && (
            <nav className={s.chips} aria-label="Миры">
              {worlds.map((w) => (
                <a
                  key={w.id}
                  href={`/workspace/openings?world=${w.id}`}
                  aria-current={selected?.id === w.id ? "page" : undefined}
                >
                  {w.name}
                  <b>
                    {openings.filter((o) => worldOf(o) === Number(w.id)).length}
                  </b>
                </a>
              ))}
            </nav>
          )}

          {worlds.length > 0 && !selected && (
            <section className={s.panel}>
              <h2>Выберите мир</h2>
              <p>
                Открытия каждого мира собраны отдельно. Выберите мир в списке
                выше — или нажмите на название в списке ниже.
              </p>
              <ul className={s.queue}>
                {worlds.map((w) => (
                  <li key={w.id}>
                    <div className={s.line}>
                      <span>
                        <a href={`/workspace/openings?world=${w.id}`}>
                          {w.name}
                        </a>
                      </span>
                      <small>
                        Открытий:{" "}
                        {
                          openings.filter((o) => worldOf(o) === Number(w.id))
                            .length
                        }
                      </small>
                    </div>
                  </li>
                ))}
              </ul>
            </section>
          )}

          {selected && (
            <WorldOpenings
              key={selected.id}
              world={selected}
              openings={openings.filter(
                (o) => worldOf(o) === Number(selected.id),
              )}
              grants={grants}
              candidates={candidates.filter(
                (e) => worldOf(e) === Number(selected.id),
              )}
              entityById={entityById}
              personById={personById}
              people={people}
              isAdmin={admin}
            />
          )}
        </div>
      </div>
    </main>
  );
}

function WorldOpenings({
  world,
  openings,
  grants,
  candidates,
  entityById,
  personById,
  people,
  isAdmin,
}: {
  world: any;
  openings: any[];
  grants: any[];
  candidates: any[];
  entityById: Map<number, any>;
  personById: Map<number, any>;
  people: any[];
  isAdmin: boolean;
}) {
  const worldFragments = [
    ...(parseClosedFragments(world.closedFragments as string | null)?.entries() ??
      []),
  ];
  const entityFragments = candidates.flatMap((entity) =>
    [
      ...(parseClosedFragments(
        entity.closedFragments as string | null | undefined,
      )?.entries() ?? []),
    ].map(([key, text]) => ({ entity, key, text })),
  );
  const slug = world.slug ?? "";

  return (
    <>
      <section className={s.panel}>
        <small>Открытия мира</small>
        <h2>
          <a href={`/worlds/${encodeURIComponent(slug)}`}>{world.name}</a>
        </h2>
        <div className={s.counters}>
          <span>
            Открытий <b>{openings.length}</b>
          </span>
          <span>
            Активных выдач <b>{grants.length}</b>
          </span>
          <span>
            Записей канона <b>{candidates.length}</b>
          </span>
        </div>
        <div className={s.links}>
          <a href={`/review?world=${encodeURIComponent(slug)}`}>
            Очередь заявок
          </a>
          <a href={`/worlds/${encodeURIComponent(slug)}?tab=encyclopedia`}>
            Энциклопедия ↗
          </a>
          {isAdmin && <a href={`/admin/collections/openings`}>Админка ↗</a>}
        </div>

        <details className={s.more}>
          <summary>Новое открытие</summary>
          <form action={createOpening} className={s.fields}>
            <input type="hidden" name="world" value={world.id} />
            <label className={s.field}>
              <span>Название</span>
              <input type="text" name="name" required maxLength={200} />
            </label>
            <label className={s.field}>
              <span>Заметка для команды мира (необязательно)</span>
              <textarea name="note" rows={2} maxLength={2000} />
            </label>

            <div>
              <span className={s.hint}>Записи канона</span>
              {candidates.length ? (
                <div className={s.picks}>
                  {candidates.map((entity) => (
                    <label className={s.pick} key={entity.id}>
                      <input
                        type="checkbox"
                        name="entities"
                        value={entity.id}
                      />
                      <span>
                        <b aria-hidden="true">
                          {entityType(entity.type)?.glyph}
                        </b>{" "}
                        {entity.name}
                      </span>
                    </label>
                  ))}
                </div>
              ) : (
                <p>
                  В этом мире пока нет доступных вам записей канона. Сначала
                  канонизируйте материалы.
                </p>
              )}
            </div>

            {(worldFragments.length > 0 || entityFragments.length > 0) && (
              <div>
                <span className={s.hint}>Закрытые фрагменты</span>
                <div className={s.picks}>
                  {worldFragments.map(([key, text]) => (
                    <label className={s.pick} key={`w:${key}`}>
                      <input
                        type="checkbox"
                        name="fragments"
                        value={`w:${key}`}
                      />
                      <span>
                        Описание мира · <code>{key}</code>
                        <small>{snippet(text)}</small>
                      </span>
                    </label>
                  ))}
                  {entityFragments.map(({ entity, key, text }) => (
                    <label className={s.pick} key={`e:${entity.id}:${key}`}>
                      <input
                        type="checkbox"
                        name="fragments"
                        value={`e:${entity.id}:${key}`}
                      />
                      <span>
                        {entity.name} · <code>{key}</code>
                        <small>{snippet(text)}</small>
                      </span>
                    </label>
                  ))}
                </div>
              </div>
            )}

            <button>Создать открытие</button>
          </form>
        </details>
      </section>

      <section className={s.panel}>
        <small>Выданные открытия</small>
        <h2>
          {openings.length
            ? `Открытий: ${openings.length}`
            : "Открытий пока нет"}
        </h2>
        {!openings.length && (
          <p>
            Создайте открытие — группу материалов мира — и выдайте его
            получателю. Получатель увидит открытые записи и закрытые фрагменты.
          </p>
        )}

        {openings.length > 0 && (
          <ul className={s.queue}>
            {openings.map((opening) => {
              const active = grants.filter(
                (g) => idOf(g.opening) === Number(opening.id),
              );
              const issued = new Set(active.map((g) => idOf(g.user)));
              const available = people.filter((p) => !issued.has(Number(p.id)));
              const entities: number[] = (opening.entities ?? [])
                .map((ref: unknown) => idOf(ref))
                .filter((id: number) => id > 0);
              const fragments: any[] = opening.fragments ?? [];
              return (
                <li key={opening.id}>
                  <div className={s.line}>
                    <span>
                      <b>{opening.name}</b>
                    </span>
                    <small>создано {dateLabel(opening.createdAt)}</small>
                  </div>
                  {opening.note && <p>{opening.note}</p>}
                  <div className={s.chips}>
                    {entities.map((id) => (
                      <span key={`e${id}`}>
                        {entityById.get(id)?.name ?? `Запись №${id}`}
                      </span>
                    ))}
                    {fragments.map((row: any) => {
                      const target = idOf(row.entity);
                      return (
                        <span key={`f${target}:${row.key}`}>
                          🔒{" "}
                          {target
                            ? `${entityById.get(target)?.name ?? `Запись №${target}`} · `
                            : "Описание мира · "}
                          {row.key}
                        </span>
                      );
                    })}
                  </div>

                  {active.length > 0 ? (
                    <div className={s.taken}>
                      <small>Выдано:</small>
                      {active.map((g) => {
                        const person = personById.get(idOf(g.user));
                        return (
                          <span key={g.id} className={s.taken}>
                            <span className={s.badge}>
                              {person?.displayName ??
                                `Пользователь №${idOf(g.user)}`}
                            </span>
                            <form action={revokeGrant}>
                              <input type="hidden" name="grant" value={g.id} />
                              <input
                                type="hidden"
                                name="world"
                                value={world.id}
                              />
                              <button className={s.ghost}>Отозвать</button>
                            </form>
                          </span>
                        );
                      })}
                    </div>
                  ) : (
                    <p>Пока никому не выдано.</p>
                  )}

                  <div className={s.acts}>
                    {available.length > 0 ? (
                      <form action={grantOpening} className={s.grant}>
                        <input
                          type="hidden"
                          name="opening"
                          value={opening.id}
                        />
                        <input type="hidden" name="world" value={world.id} />
                        <select
                          name="user"
                          required
                          aria-label="Кому выдать открытие"
                        >
                          <option value="">Кому выдать…</option>
                          {available.map((person) => (
                            <option key={person.id} value={person.id}>
                              {person.displayName}
                              {person.role && person.role !== "initiate"
                                ? ` · ${
                                    roleLabels[
                                      person.role as keyof typeof roleLabels
                                    ] ?? ""
                                  }`
                                : ""}
                            </option>
                          ))}
                        </select>
                        <button>Выдать</button>
                      </form>
                    ) : (
                      <small>Все пользователи уже получили это открытие.</small>
                    )}
                    <form action={deleteOpening}>
                      <input
                        type="hidden"
                        name="opening"
                        value={opening.id}
                      />
                      <input type="hidden" name="world" value={world.id} />
                      <button className={s.ghost}>Удалить открытие</button>
                    </form>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </section>
    </>
  );
}
