import { History } from "../workspace/materials/History";
import { atLeast } from "@/access";
import { notFound, redirect } from "next/navigation";
import { RichText } from "@payloadcms/richtext-lexical/react";
import type { Where } from "payload";
import { entityType, stageLabels, visibilityLabels } from "@/lib/entities";
import { session } from "../session";
import { mediaAlt, mediaUrl } from "@/lib/media";
import { decide } from "./actions";
import s from "./review.module.css";

export const metadata = {
  title: "Очередь заявок · Маяк Междумирья",
  robots: { index: false },
};
export const dynamic = "force-dynamic";

const messages = {
  returned: "Материал возвращён автору. Комментарий сохранён.",
  approved: "Заявка переведена в «Одобрено».",
  canon: "Запись переведена в «Канон».",
} as const;

const errors = {
  rights: "Для этого действия нужны права Администратора или Хранителя.",
  invalid: "Запрос не распознан. Обновите страницу и повторите.",
  denied: "Изменения не применены: запись вне ваших миров или уже недоступна.",
} as const;

export default async function Review({
  searchParams,
}: {
  searchParams: Promise<{
    page?: string;
    world?: string;
    done?: string;
    error?: string;
  }>;
}) {
  const query = await searchParams;
  const { payload, user } = await session();
  if (!user) redirect("/login?next=/review");
  if (!atLeast(user, "curator")) notFound();

  const page =
    typeof query.page === "string" && /^[1-9]\d{0,3}$/.test(query.page)
      ? Number(query.page)
      : 1;
  const worldSlug =
    typeof query.world === "string" ? query.world.slice(0, 80) : "";

  const scope = atLeast(user, "admin")
    ? {}
    : { where: { curators: { in: [user.id] } } as Where };
  const worlds = await payload.find({
    collection: "worlds",
    user,
    overrideAccess: false,
    draft: false,
    pagination: false,
    limit: 0,
    sort: "name",
    depth: 0,
    select: { name: true, slug: true },
    ...scope,
  });
  const world = worlds.docs.find((item) => item.slug === worldSlug);

  if (worldSlug && !world) notFound();
  const conditions: Where[] = [
    { _status: { equals: "published" } },
    { needsChanges: { equals: false } },
    { stage: { in: ["draft", "approved"] } },
    { world: { in: worlds.docs.length ? worlds.docs.map((w) => w.id) : [-1] } },
  ];
  if (world) conditions.push({ world: { equals: world.id } });

  const queue = await payload.find({
    collection: "entities",
    user,
    overrideAccess: false,
    draft: false,
    where: { and: conditions },
    sort: "-createdAt",
    depth: 1,
    limit: 10,
    page,
    select: {
      name: true,
      slug: true,
      type: true,
      stage: true,
      visibility: true,
      code: true,
      summary: true,
      image: true,
      body: true,
      gameDate: true,
      affectsWorlds: true,
      reviewLog: true,
      tags: true,
      related: true,
      world: true,
      author: true,
      updatedAt: true,
      createdAt: true,
    },
  });

  // При выборочных полях связанный автор приходит без имени. Дочитываем
  // имена отдельным запросом — иначе в очереди стоит «Автор не указан».
  const authorIds = [
    ...new Set(
      queue.docs
        .map((row) =>
          typeof row.author === "object" && row.author
            ? row.author.id
            : row.author,
        )
        .filter((value): value is number => typeof value === "number"),
    ),
  ];
  const authorNames = new Map<number, string>(
    authorIds.length
      ? (
          await payload.find({
            collection: "users",
            overrideAccess: true,
            depth: 0,
            limit: 0,
            pagination: false,
            where: { id: { in: authorIds } },
            select: { displayName: true },
          })
        ).docs.map((person) => [person.id, person.displayName])
      : [],
  );

  // Связанные записи заявок: показываем только те, что проверяющему доступны.
  // Названия читаем отдельным запросом — при выборке с depth они приходят без имён.
  const relatedIds = [
    ...new Set(
      queue.docs
        .flatMap((row) => row.related ?? [])
        .map((row) =>
          typeof row.entity === "number" ? row.entity : row.entity?.id,
        )
        .filter((id): id is number => typeof id === "number"),
    ),
  ];
  const relatedNames = new Map<number, { name: string; type: string }>(
    relatedIds.length
      ? (
          await payload.find({
            collection: "entities",
            user,
            overrideAccess: false,
            draft: false,
            depth: 0,
            limit: 0,
            pagination: false,
            where: { id: { in: relatedIds } },
            select: { name: true, type: true },
          })
        ).docs.map((doc) => [doc.id, { name: doc.name, type: doc.type ?? "" }])
      : [],
  );

  const back = (changes: Record<string, string | number> = {}) => {
    const params = new URLSearchParams();
    if (worldSlug) params.set("world", worldSlug);
    if (page > 1) params.set("page", String(page));
    for (const [key, value] of Object.entries(changes)) {
      if (value === "" || value === 0) params.delete(key);
      else params.set(key, String(value));
    }
    const search = params.toString();
    return search ? `/review?${search}` : "/review";
  };

  const pending = queue.totalDocs;
  const admin = atLeast(user, "admin");

  return (
    <main className={s.main}>
      <div className={s.crumb}>
        <a href="/">Главная</a> / Очередь заявок
      </div>

      <header className={s.head}>
        <small>{admin ? "Модерация архива" : "Модерация своих миров"}</small>
        <h1>Очередь заявок</h1>
        <p>
          Проверьте материалы своего мира. После канонизации доступ к записи
          определяется её видимостью.
        </p>
      </header>

      {typeof query.done === "string" &&
        messages[query.done as keyof typeof messages] && (
          <p className={s.ok} role="status">
            {messages[query.done as keyof typeof messages]}
          </p>
        )}
      {typeof query.error === "string" &&
        errors[query.error as keyof typeof errors] && (
          <p className={s.fail} role="alert">
            {errors[query.error as keyof typeof errors]}
          </p>
        )}

      <div className={s.bar}>
        <span className={s.count}>
          {pending ? `Ожидают решения: ${pending}` : "Очередь пуста"}
        </span>
        {worlds.docs.length > 1 && (
          <nav className={s.worlds} aria-label="Фильтр по мирам">
            <a
              href={back({ world: "", page: 0 })}
              aria-current={!world ? "page" : undefined}
            >
              Все миры
            </a>
            {worlds.docs.map((item) => (
              <a
                key={item.id}
                href={back({ world: item.slug ?? "", page: 0 })}
                aria-current={item.slug === worldSlug ? "page" : undefined}
              >
                {item.name}
              </a>
            ))}
          </nav>
        )}
      </div>

      {queue.docs.map((entity) => {
        const info = entityType(entity.type);
        const entityWorld =
          typeof entity.world === "object" ? entity.world : null;
        const authorId =
          typeof entity.author === "object" && entity.author
            ? entity.author.id
            : entity.author;
        const author =
          (typeof authorId === "number" ? authorNames.get(authorId) : null) ||
          (typeof entity.author === "object" &&
          entity.author &&
          "displayName" in entity.author
            ? entity.author.displayName
            : "Автор не указан");
        const created = new Date(entity.createdAt).toLocaleDateString("ru-RU", {
          timeZone: "UTC",
          day: "numeric",
          month: "long",
          year: "numeric",
        });
        return (
          <article
            className={s.card}
            key={entity.id}
            id={`entity-${entity.id}`}
          >
            <div className={s.meta}>
              <span>
                <b aria-hidden="true">{info?.glyph}</b>{" "}
                {info?.singular ?? "Запись"}
                {entity.code && <i className={s.code}>{entity.code}</i>}
              </span>
              <span>{entityWorld?.name ?? "Мир не указан"}</span>
              <span>
                {entity.visibility !== "public"
                  ? visibilityLabels[entity.visibility]
                  : "Открытая"}
                {entity.gameDate
                  ? ` · игра ${new Date(entity.gameDate).toLocaleDateString("ru-RU")}`
                  : ""}
              </span>
              {entity.affectsWorlds && (
                <span className={s.flag}>Затрагивает другие миры</span>
              )}
              <span className={s.stage} data-stage={entity.stage}>
                {stageLabels[entity.stage]}
              </span>
            </div>

            <h2>{entity.name}</h2>
            <p className={s.by}>
              {author} · {created}
            </p>

            {entity.summary && <p className={s.summary}>{entity.summary}</p>}
            {entity.related?.length ? (
              <div className={s.links}>
                <small>Связанные записи</small>
                <ul>
                  {entity.related.map((row, index) => {
                    const id =
                      typeof row.entity === "number"
                        ? row.entity
                        : (row.entity?.id ?? 0);
                    const found = relatedNames.get(id);
                    return (
                      <li key={row.id ?? index}>
                        <span aria-hidden="true">
                          {entityType(found?.type)?.glyph ?? "·"}
                        </span>
                        <span>
                          {found?.name ?? `Запись №${id}`}
                          {row.label && <i> · {row.label}</i>}
                        </span>
                      </li>
                    );
                  })}
                </ul>
              </div>
            ) : null}
            {mediaUrl(entity.image) && (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                className={s.preview}
                src={mediaUrl(entity.image)}
                alt={mediaAlt(entity.image)}
              />
            )}
            {entity.body?.root?.children?.length ? (
              <details className={s.body}>
                <summary>Показать текст заявки</summary>
                <div className={s.rich}>
                  <RichText data={entity.body} />
                </div>
              </details>
            ) : (
              <p className={s.summary}>Автор не добавил основной текст.</p>
            )}

            {entity.tags?.length ? (
              <div className={s.tags}>
                {entity.tags.map((tag) => (
                  <span key={tag.id ?? tag.tag}>{tag.tag}</span>
                ))}
              </div>
            ) : null}

            <History value={entity.reviewLog} />
            <details className={s.body}>
              <summary>Вернуть на доработку</summary>
              <form action={decide} className={s.feedback}>
                <input type="hidden" name="id" value={entity.id} />
                <input type="hidden" name="back" value={back()} />
                <input type="hidden" name="stamp" value={entity.updatedAt} />
                <input type="hidden" name="intent" value="return" />
                <label>
                  Что нужно исправить?
                  <textarea name="reason" rows={4} required maxLength={2000} />
                </label>
                <button className={s.secondary}>Отправить автору</button>
              </form>
            </details>
            <div className={s.actions}>
              <form action={decide}>
                <input type="hidden" name="id" value={entity.id} />
                <input type="hidden" name="stamp" value={entity.updatedAt} />
                <input type="hidden" name="back" value={back()} />
                <button className={s.primary}>
                  {admin ? "Одобрить и канонизировать" : "Канонизировать"}
                </button>
              </form>
              {admin && (
                <a
                  className={s.link}
                  href={`/admin/collections/entities/${entity.id}`}
                >
                  Открыть в админке ↗
                </a>
              )}
            </div>
          </article>
        );
      })}

      {!queue.docs.length && (
        <p className={s.empty}>
          {world
            ? "В этом мире нет заявок, ожидающих решения."
            : "Заявок, ожидающих решения, нет. Новые появятся здесь автоматически."}
          {page > 1 && (
            <>
              {" "}
              <a href={back({ page: 0 })}>К первой странице</a>
            </>
          )}
        </p>
      )}

      {queue.totalPages > 1 && (
        <nav className={s.pages} aria-label="Страницы очереди">
          {queue.hasPrevPage && <a href={back({ page: page - 1 })}>← Назад</a>}
          <span>
            {page} / {queue.totalPages}
          </span>
          {queue.hasNextPage && <a href={back({ page: page + 1 })}>Далее →</a>}
        </nav>
      )}
    </main>
  );
}
