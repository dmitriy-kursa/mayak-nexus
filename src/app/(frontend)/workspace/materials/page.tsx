import { notFound, redirect } from "next/navigation";
import { RichText } from "@payloadcms/richtext-lexical/react";
import { atLeast } from "@/access";
import { entityType, visibilityLabels } from "@/lib/entities";
import { mediaAlt, mediaUrl } from "@/lib/media";
import { session } from "../../session";
import { Editor } from "./Editor";
import { History } from "./History";
import { SendButton } from "./SendButton";
import { labels, state, worldsFor, plain, path } from "./model";
import s from "./desk.module.css";
export const dynamic = "force-dynamic";
export const metadata = {
  title: "Мои материалы · Маяк Междумирья",
  robots: { index: false },
};
const status = { ...labels, draft: "Черновик" };
export default async function Materials({
  searchParams,
}: {
  searchParams: Promise<{
    id?: string;
    new?: string;
    tab?: string;
    saved?: string;
    page?: string;
  }>;
}) {
  const { payload, user } = await session();
  if (!user) redirect("/login?next=/workspace");
  if (!atLeast(user, "gm")) notFound();
  const q = await searchParams;
  const worlds = await worldsFor(payload, user);
  const { docs } = await payload.find({
    collection: "entities",
    user,
    overrideAccess: false,
    draft: true,
    depth: 1,
    pagination: false,
    limit: 0,
    sort: "-updatedAt",
    where: { author: { equals: user.id } },
    select: {
      name: true,
      world: true,
      author: true,
      stage: true,
      visibility: true,
      _status: true,
      needsChanges: true,
      type: true,
      summary: true,
      image: true,
      updatedAt: true,
    },
  });
  const tab = q.tab && Object.hasOwn(labels, q.tab) ? q.tab : "all";
  const list = docs.filter((e) => tab === "all" || state(e) === tab);
  const page = Math.max(
    1,
    Math.min(Math.ceil(list.length / 12), Math.floor(Number(q.page)) || 1),
  );
  const selected = docs.find((e) => String(e.id) === q.id);
  if (q.id && !selected) notFound();
  const item = selected
    ? await payload.findByID({
        collection: "entities",
        id: selected.id,
        depth: 0,
        user,
        overrideAccess: false,
        draft: true,
      })
    : null;
  if (item && item.author !== user.id) notFound();

  // Запись запрошена без глубины, поэтому в item.image лежит идентификатор,
  // а не документ. Дочитываем файл: нужны имя для ссылки и подпись.
  const pictureRef = item?.image;
  const pictureId =
    typeof pictureRef === "object" && pictureRef
      ? pictureRef.id
      : typeof pictureRef === "number"
        ? pictureRef
        : null;
  const picture = pictureId
    ? await payload
        .findByID({
          collection: "media",
          id: pictureId,
          depth: 0,
          user,
          overrideAccess: false,
          disableErrors: true,
        })
        .catch(() => null)
    : null;
  const world = worlds.find((w) =>
    item ? w.id === item.world : String(w.id) === q.new,
  );
  if (q.new && q.new !== "choose" && !world) notFound();
  const edit = world && (!item || ["draft", "revision"].includes(state(item)));
  const notice = docs.filter((e) => state(e) === "revision").length;
  return (
    <main className={s.main}>
      <a href="/workspace">Мои миры</a>　/　<a href={path}>Мои материалы</a>
      <div className={s.banner}>
        <div>
          <small>Рабочее пространство</small>
          <h1>
            {item
              ? "Карточка материала"
              : q.new
                ? "Новая запись"
                : "Мои материалы"}
          </h1>
        </div>
        {!q.new && worlds.length > 0 && (
          <a
            className={s.cta}
            href={`${path}?new=${worlds.length === 1 ? worlds[0].id : "choose"}`}
          >
            ＋ Создать запись
          </a>
        )}
      </div>
      <div className={s.grid}>
        <aside className={s.menu}>
          {Object.entries({ all: "Все материалы", ...labels }).map(([k, v]) => (
            <a
              key={k}
              href={`${path}?tab=${k}`}
              aria-current={!item && !q.new && tab === k ? "page" : undefined}
            >
              {v}
              <span>
                {k === "all"
                  ? docs.length
                  : docs.filter((e) => state(e) === k).length}
              </span>
            </a>
          ))}
          <a href="/workspace">← Мои миры</a>
          {atLeast(user, "curator") && <a href="/review">Очередь заявок ↗</a>}
        </aside>
        <div>
          {q.new === "choose" ? (
            <section className={s.card}>
              <h2>Выберите мир</h2>
              {worlds.map((w) => (
                <p key={w.id}>
                  <a href={`${path}?new=${w.id}`}>{w.name} →</a> · {w.job}
                </p>
              ))}
            </section>
          ) : item || q.new ? (
            <section className={s.card}>
              <small>
                {world?.name ?? "Архив"} ·{" "}
                {item ? status[state(item)] : world?.job}
              </small>
              {item && (
                <>
                  <h2>{item.name}</h2>
                  {q.saved === "1" && (
                    <p role="status">
                      Изменения сохранены. Статус: {status[state(item)]}.
                    </p>
                  )}
                  <History value={item.reviewLog} />
                </>
              )}
              {edit && world ? (
                <Editor
                  key={item ? `${item.id}:${item.updatedAt}` : world.id}
                  world={world.id}
                  auto={world.job !== "Мастер"}
                  owner={user.role === "lorekeeper"}
                  initial={
                    item
                      ? {
                          id: item.id,
                          name: item.name,
                          stamp: item.updatedAt,
                          type: item.type,
                          visibility: item.visibility,
                          summary: item.summary ?? "",
                          text: plain(item.body),
                          picture: picture
                            ? {
                                id: picture.id,
                                url: mediaUrl(picture) ?? "",
                                alt: picture.alt ?? "",
                              }
                            : null,
                        }
                      : undefined
                  }
                />
              ) : (
                item && (
                  <>
                    <p>
                      {entityType(item.type)?.singular} ·{" "}
                      {visibilityLabels[item.visibility]}
                    </p>
                    {item.image && mediaUrl(item.image) && (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img
                        className={s.thumb}
                        src={mediaUrl(item.image)}
                        alt={mediaAlt(item.image)}
                      />
                    )}
                    <p>{item.summary}</p>
                    {item.body && <RichText data={item.body} />}
                    {world && item.slug && state(item) === "canon" && (
                      <a
                        href={`/worlds/${encodeURIComponent(world.slug)}/${encodeURIComponent(item.slug)}`}
                      >
                        В энциклопедию ↗
                      </a>
                    )}
                  </>
                )
              )}
            </section>
          ) : (
            <>
              {notice > 0 && tab === "all" && (
                <p role="status">
                  <a href={`${path}?tab=revision`}>
                    На доработке: {notice} · Открыть замечания →
                  </a>
                </p>
              )}
              {!list.length && (
                <section className={s.card}>
                  <h2>
                    {tab === "all"
                      ? "Здесь пока нет материалов"
                      : "В этом разделе пока пусто"}
                  </h2>
                  <p>
                    {worlds.length
                      ? "Создайте запись и сохраните её как личный черновик."
                      : "Для новых записей нужно назначение в опубликованном мире."}
                  </p>
                </section>
              )}
              {list.slice(12 * (page - 1), 12 * page).map((e) => (
                <section className={s.card} data-state={state(e)} key={e.id}>
                  <small>
                    {status[state(e)]} ·{" "}
                    {worlds.find((w) => w.id === e.world)?.name ?? "Архив"}
                  </small>
                  {mediaUrl(e.image) && (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img
                      className={s.mini}
                      src={mediaUrl(e.image)}
                      alt={mediaAlt(e.image)}
                      loading="lazy"
                    />
                  )}
                  <h2>{e.name}</h2>
                  <p>
                    {entityType(e.type)?.singular} ·{" "}
                    {visibilityLabels[e.visibility]} ·{" "}
                    {new Date(e.updatedAt).toLocaleDateString("ru-RU")}
                  </p>
                  {e.summary && <p>{e.summary.slice(0, 210)}</p>}
                  <a href={`${path}?id=${e.id}`}>
                    {state(e) === "revision"
                      ? "Прочитать комментарий"
                      : state(e) === "draft"
                        ? "Продолжить работу"
                        : "Открыть материал"}{" "}
                    →
                  </a>
                  {(state(e) === "draft" || state(e) === "revision") && (
                    <SendButton id={e.id} />
                  )}
                </section>
              ))}
              {page > 1 && (
                <a href={`${path}?tab=${tab}&page=${page - 1}`}>← Назад　</a>
              )}
              {page * 12 < list.length && (
                <a href={`${path}?tab=${tab}&page=${page + 1}`}>Далее →</a>
              )}
            </>
          )}
        </div>
      </div>
    </main>
  );
}
