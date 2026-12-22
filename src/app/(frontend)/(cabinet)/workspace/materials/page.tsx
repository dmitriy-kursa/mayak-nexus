import { notFound, redirect } from "next/navigation";
import { RichText } from "@payloadcms/richtext-lexical/react";
import { atLeast } from "@/access";
import { entityType, visibilityLabels } from "@/lib/entities";
import { CABINET } from "@/lib/cabinet";
import { applicationState } from "@/lib/applications";
import { mediaAlt, mediaUrl } from "@/lib/media";
import { canProposeChange } from "@/lib/proposals";
import { session } from "../../../session";
import { Editor } from "./Editor";
import { History } from "./History";
import { SendButton } from "./SendButton";
import { DeleteButton } from "./DeleteButton";
import { richJson } from "@/lib/richDoc";
import { canonChoices, labels, state, worldsFor, path } from "./model";
import s from "./desk.module.css";
import c from "../../cabinet.module.css";
import { Chips, Crumbs, PageHead, Tabs } from "../../_ui/parts";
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
    proposal?: string;
    tab?: string;
    saved?: string;
    page?: string;
    world?: string;
    q?: string;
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
      gameDate: true,
      affectsWorlds: true,
      tags: true,
      related: true,
      code: true,
      proposalFor: true,
      updatedAt: true,
    },
  });
  const tab = q.tab && Object.hasOwn(labels, q.tab) ? q.tab : "all";
  const worldId = worlds.find((w) => String(w.id) === q.world)?.id ?? 0;
  const query = String(q.q ?? "")
    .trim()
    .slice(0, 80);
  const needle = query.toLocaleLowerCase("ru");
  // Связь «мир» в выборке приходит и числом, и документом — приводим к id.
  const worldOf = (e: { world: unknown }) =>
    typeof e.world === "object" && e.world
      ? (e.world as { id: number }).id
      : Number(e.world);
  // REV-01 — предложение к канону. ?proposal=<id> открывает редактор новой записи, заполненный
  // полями канонической записи; ссылку proposalFor на сервер передаёт редактор.
  const proposalId =
    typeof q.proposal === "string" && /^[1-9]\d{0,6}$/.test(q.proposal)
      ? Number(q.proposal)
      : 0;
  const proposalTarget = proposalId
    ? await payload
        .findByID({
          collection: "entities",
          id: proposalId,
          user,
          overrideAccess: false,
          draft: false,
          depth: 1,
          disableErrors: true,
        })
        .catch(() => null)
    : null;
  const proposeWorld = proposalTarget ? worldOf(proposalTarget) : 0;
  const proposeTarget =
    proposalTarget &&
    proposalTarget._status === "published" &&
    proposalTarget.stage === "canon" &&
    !proposalTarget.proposalFor &&
    worlds.some((w) => w.id === proposeWorld) &&
    (await canProposeChange(payload, user, proposeWorld))
      ? proposalTarget
      : null;
  const scoped = docs.filter(
    (e) =>
      (!worldId || worldOf(e) === worldId) &&
      (!needle ||
        `${e.name} ${e.summary ?? ""}`
          .toLocaleLowerCase("ru")
          .includes(needle)),
  );
  const list = scoped.filter((e) => tab === "all" || state(e) === tab);
  // Ссылки внутри раздела сохраняют выбранные мир, поиск и вкладку.
  const keep = (
    over: { tab?: string; world?: number | ""; q?: string; page?: number } = {},
  ) => {
    const params = new URLSearchParams();
    const nextTab = over.tab ?? tab;
    if (nextTab && nextTab !== "all") params.set("tab", nextTab);
    const nextWorld = over.world === undefined ? worldId : over.world;
    if (nextWorld) params.set("world", String(nextWorld));
    const nextQuery = over.q === undefined ? query : over.q;
    if (nextQuery) params.set("q", nextQuery);
    if (over.page && over.page > 1) params.set("page", String(over.page));
    const search = params.toString();
    return search ? `${path}?${search}` : path;
  };
  const cardHref = (id: number) => {
    const base = keep();
    return `${base}${base.includes("?") ? "&" : "?"}id=${id}`;
  };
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
    item
      ? w.id === item.world
      : proposeTarget
        ? w.id === proposeWorld
        : String(w.id) === q.new,
  );
  // Опубликованные миры для выбора затронутых (v0.6.0): нужны только в форме.
  const scopeWorlds = worlds.length
    ? (
        await payload.find({
          collection: "worlds",
          overrideAccess: true,
          draft: false,
          depth: 0,
          pagination: false,
          limit: 0,
          sort: "name",
          where: { _status: { equals: "published" } },
          select: { name: true },
        })
      ).docs.map((w) => ({ id: w.id, name: w.name }))
    : [];
  if (q.new && q.new !== "choose" && !world) notFound();
  const edit = world && (!item || ["draft", "revision"].includes(state(item)));

  // Запись может входить в пакет заявок: тогда она уходит Куратору и решается
  // только вместе с пакетом — предупреждаем об этом прямо в карточке.
  const bundle = item
    ? await payload
        .find({
          collection: "applications",
          user,
          overrideAccess: false,
          draft: false,
          depth: 0,
          limit: 1,
          where: { changes: { in: [item.id] } },
          select: {
            title: true,
            stage: true,
            needsChanges: true,
            submittedAt: true,
          },
        })
        .then((r) => r.docs[0] ?? null)
        .catch(() => null)
    : null;
  const bundleNote = bundle
    ? {
        draft:
          "пакет ещё не отправлен — отправьте его целиком в «Пакетах заявок»",
        waiting:
          "пакет ждёт решения Куратора — оно принимается сразу по всем его заявкам",
        approved:
          "пакет ждёт решения Куратора — оно принимается сразу по всем его заявкам",
        revision:
          "пакет на доработке — поправьте записи и отправьте пакет снова",
        canon: "пакет уже в каноне",
      }[applicationState(bundle as any)]
    : "";

  // Связанные записи: выбирают из канона этого мира, доступного автору.
  // В просмотре показываем только те связанные записи, что автору видны.
  const source = item ?? proposeTarget;
  const linkedIds = (source?.related ?? [])
    .map((row: any) => (typeof row.entity === "number" ? row.entity : row.entity?.id))
    .filter((id: unknown): id is number => typeof id === "number");
  const choices: { id: number; name: string; type: string }[] =
    edit && world
      ? await canonChoices(payload, user, world.id, item?.id ?? 0)
      : [];
  const linkedDocs = linkedIds.length
    ? (
        await payload.find({
          collection: "entities",
          user,
          overrideAccess: false,
          draft: false,
          depth: 0,
          limit: 50,
          where: { id: { in: linkedIds } },
          select: { name: true, type: true },
        })
      ).docs
    : [];
  const names = new Map<number, { name: string; type: string }>();
  for (const choice of choices) names.set(choice.id, choice);
  for (const doc of linkedDocs)
    names.set(doc.id, { name: doc.name, type: doc.type ?? "" });
  const links = (source?.related ?? []).map((row: any) => {
    const id =
      typeof row.entity === "number" ? row.entity : (row.entity?.id ?? 0);
    const found = names.get(id);
    return {
      entity: id,
      label: row.label ?? "",
      name: found?.name ?? `Запись №${id}`,
      type: found?.type ?? "",
    };
  });
  // Связанная запись могла выйти из канона — в списке выбора она всё равно нужна, чтобы её можно было снять.
  for (const link of links)
    if (link.entity && !choices.some((c) => c.id === link.entity))
      choices.push({ id: link.entity, name: link.name, type: link.type });
  // REV-01: поля формы предложения берём из канонической записи; картинку — её же.
  const proposalImageRef = proposeTarget?.image;
  const proposalImageId =
    typeof proposalImageRef === "object" && proposalImageRef
      ? proposalImageRef.id
      : typeof proposalImageRef === "number"
        ? proposalImageRef
        : null;
  const proposalPictureDoc =
    proposeTarget && !item && proposalImageId
      ? await payload
          .findByID({
            collection: "media",
            id: proposalImageId,
            depth: 0,
            user,
            overrideAccess: false,
            disableErrors: true,
          })
          .catch(() => null)
      : null;
  const proposalPicture = proposalPictureDoc
    ? {
        id: proposalPictureDoc.id,
        url: mediaUrl(proposalPictureDoc as any) ?? "",
        alt: proposalPictureDoc.alt ?? "",
      }
    : null;
  const proposalInitial =
    proposeTarget && !item
      ? {
          id: 0,
          stamp: "",
          name: proposeTarget.name,
          type: proposeTarget.type,
          visibility: proposeTarget.visibility,
          summary: proposeTarget.summary ?? "",
          body: richJson(proposeTarget.body),
          gameDate: proposeTarget.gameDate
            ? String(proposeTarget.gameDate).slice(0, 10)
            : "",
          scope: "world",
          affectedWorlds: [] as number[],
          tags: (proposeTarget.tags ?? [])
            .map((row: any) => row.tag ?? "")
            .join(", "),
          code: proposeTarget.code ?? "",
          related: links.map((l) => ({ entity: l.entity, label: l.label })),
          picture: proposalPicture,
        }
      : undefined;
  const notice = scoped.filter((e) => state(e) === "revision").length;
  return (
    <main className={s.main}>
      <Crumbs
        items={
          item || q.new || proposeTarget
            ? [
                { label: "Мои материалы", href: keep() },
                {
                  label: item
                    ? "Карточка материала"
                    : proposeTarget
                      ? "Предложение к канону"
                      : "Новая запись",
                },
              ]
            : [{ label: "Мои материалы" }]
        }
      />
      <PageHead
        title={
          item
            ? "Карточка материала"
            : proposeTarget
              ? "Предложение к канону"
              : q.new
                ? "Новая запись"
                : "Мои материалы"
        }
        lead={
          !q.new && !item && !proposeTarget
            ? "Ваши записи и одиночные заявки: черновик можно дописать и отправить Куратору по одной. Несколько заявок сразу собирает пакет заявок — Куратор решает его целиком."
            : undefined
        }
        actions={
          !q.new && !proposeTarget && worlds.length > 0 ? (
            <>
              <a
                className={c.btnGhost}
                href={`${CABINET.quick}${
                  worlds.length === 1 ? `?world=${worlds[0].id}` : ""
                }`}
              >
                ⚡ Быстрая заявка
              </a>
              <a className={c.btnGhost} href={CABINET.applications}>
                Пакеты заявок
              </a>
              <a
                className={c.btn}
                href={`${path}?new=${
                  worlds.length === 1 ? worlds[0].id : "choose"
                }`}
              >
                ＋ Создать запись
              </a>
            </>
          ) : undefined
        }
      />
      <Tabs
        label="Статусы материалов"
        items={Object.entries({ all: "Все материалы", ...labels }).map(
          ([k, v]) => ({
            href: keep({ tab: k, page: 0 }),
            label: `${v} (${
              k === "all"
                ? scoped.length
                : scoped.filter((e) => state(e) === k).length
            })`,
            current: !item && !q.new && tab === k,
          }),
        )}
      />
      {worlds.length > 1 && (
        <Chips
          label="Миры"
          items={[
            {
              href: keep({ world: "", page: 0 }),
              label: "Все миры",
              current: !worldId,
            },
            ...worlds.map((w) => ({
              href: keep({ world: w.id, page: 0 }),
              label: w.name,
              count: docs.filter((e) => worldOf(e) === w.id).length,
              current: worldId === w.id,
            })),
          ]}
        />
      )}
          {q.new === "choose" ? (
            <section className={s.card}>
              <h2>Выберите мир</h2>
              {worlds.map((w) => (
                <p key={w.id}>
                  <a href={`${path}?new=${w.id}`}>{w.name} →</a> · {w.job}
                </p>
              ))}
            </section>
          ) : item || q.new || proposeTarget ? (
            <section className={s.card}>
              <small>
                {world?.name ?? "Архив"} ·{" "}
                {item
                  ? status[state(item)]
                  : proposeTarget
                    ? "Предложение к канону"
                    : world?.job}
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
                  {bundle && (
                    <p>
                      Запись входит в пакет заявок{" "}
                      <a
                        href={`${CABINET.applications}#package-${bundle.id}`}
                      >
                        «{bundle.title}»
                      </a>{" "}
                      — {bundleNote}. Пакет решается только целиком.
                    </p>
                  )}
                </>
              )}
              {!item && proposeTarget && (
                <>
                  <h2>Предложение к записи «{proposeTarget.name}»</h2>
                  <p>
                    Вы предлагаете изменение канонической записи. Пока предложение не утвердит
                    Куратор, канон не меняется. Отправьте предложение на рассмотрение — оно
                    появится в очереди заявок со сравнением «Было / Предлагается / Сейчас».
                  </p>
                </>
              )}
              {edit && world ? (
                <Editor
                  // EDIT-01: ключ без updatedAt — штамп меняется при каждом автосохранении,
                  // и пересборка страницы не должна пересоздавать редактор (значения и фокус остаются).
                  key={
                    item
                      ? item.id
                      : proposeTarget
                        ? `proposal:${proposeTarget.id}`
                        : `new:${world.id}`
                  }
                  world={world.id}
                  auto={world.job !== "Мастер"}
                  owner={user.role === "lorekeeper"}
                  canCode={atLeast(user, "curator")}
                  canMultiverse={atLeast(user, "admin")}
                  worlds={scopeWorlds}
                  choices={choices}
                  proposalFor={proposeTarget?.id}
                  initial={
                    item
                      ? {
                          id: item.id,
                          name: item.name,
                          stamp: item.updatedAt,
                          type: item.type,
                          visibility: item.visibility,
                          summary: item.summary ?? "",
                          body: richJson(item.body),
                          gameDate: item.gameDate
                            ? item.gameDate.slice(0, 10)
                            : "",
                          scope:
                            item.scope ??
                            (item.affectsWorlds ? "crossworld" : "world"),
                          affectedWorlds: (item.affectedWorlds ?? []).map(
                            (w: any) =>
                              typeof w === "object" && w ? w.id : Number(w),
                          ),
                          tags: (item.tags ?? [])
                            .map((t) => t.tag)
                            .join(", "),
                          code: item.code ?? "",
                          related: links.map((l) => ({
                            entity: l.entity,
                            label: l.label,
                          })),
                          picture: picture
                            ? {
                                id: picture.id,
                                url: mediaUrl(picture) ?? "",
                                alt: picture.alt ?? "",
                              }
                            : null,
                        }
                      : proposalInitial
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
                    {links.length > 0 && (
                      <>
                        <p>Связанные записи</p>
                        <ul className={s.relatedList}>
                          {links.map((link) => (
                            <li key={link.entity}>
                              {link.name}
                              {link.label && <small> · {link.label}</small>}
                            </li>
                          ))}
                        </ul>
                      </>
                    )}
                    {item.body && <RichText data={item.body} />}
                    {world && item.slug && state(item) === "canon" && !item.proposalFor && (
                      <a
                        href={`/worlds/${encodeURIComponent(world.slug)}/${encodeURIComponent(item.slug)}`}
                      >
                        В энциклопедию
                      </a>
                    )}
                  </>
                )
              )}
            </section>
          ) : (
            <>
              <form
                className={s.search}
                method="get"
                action={path}
                role="search"
              >
                {tab !== "all" && (
                  <input type="hidden" name="tab" value={tab} />
                )}
                {worldId ? (
                  <input type="hidden" name="world" value={worldId} />
                ) : null}
                <input
                  type="search"
                  name="q"
                  defaultValue={query}
                  maxLength={80}
                  placeholder="Поиск по названию и описанию"
                  aria-label="Поиск по моим материалам"
                />
                <button type="submit">Найти</button>
                {(query || worldId) && (
                  <a
                    className={s.reset}
                    href={keep({ q: "", world: "", page: 0 })}
                  >
                    Сбросить
                  </a>
                )}
              </form>
              {notice > 0 && tab === "all" && (
                <p role="status">
                  <a href={keep({ tab: "revision", page: 0 })}>
                    На доработке: {notice} · Открыть замечания →
                  </a>
                </p>
              )}
              {!list.length && (
                <section className={s.card}>
                  <h2>
                    {query || worldId
                      ? "Ничего не найдено"
                      : tab === "all"
                        ? "Здесь пока нет материалов"
                        : "В этом разделе пока пусто"}
                  </h2>
                  <p>
                    {query || worldId
                      ? "Измените запрос или выберите другой мир."
                      : worlds.length
                        ? "Создайте запись и сохраните её как личный черновик."
                        : "Для новых записей нужно назначение в опубликованном мире."}
                  </p>
                </section>
              )}
              {list.slice(12 * (page - 1), 12 * page).map((e) => (
                <section className={s.card} data-state={state(e)} key={e.id}>
                  <small>
                    {status[state(e)]} ·{" "}
                    {worlds.find((w) => w.id === worldOf(e))?.name ?? "Архив"}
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
                    {e.gameDate
                      ? ` · игра ${new Date(e.gameDate).toLocaleDateString("ru-RU")}`
                      : ""}
                  </p>
                  {e.affectsWorlds && (
                    <p className={s.flag}>Затрагивает другие миры</p>
                  )}
                  {e.tags?.length ? (
                    <p className={s.flag}>
                      {e.tags.map((t) => t.tag).join(" · ")}
                    </p>
                  ) : null}
                  {e.related?.length ? (
                    <p className={s.flag}>
                      Связанные записи: {e.related.length}
                    </p>
                  ) : null}
                  {e.summary && <p>{e.summary.slice(0, 210)}</p>}
                  <a href={cardHref(e.id)}>
                    {state(e) === "revision"
                      ? "Прочитать комментарий"
                      : state(e) === "draft"
                        ? "Продолжить работу"
                        : "Открыть материал"}{" "}
                    →
                  </a>
                  {(state(e) === "draft" || state(e) === "revision") && (
                    <>
                      <SendButton id={e.id} />
                      <DeleteButton id={e.id} />
                    </>
                  )}
                </section>
              ))}
              {page > 1 && (
                <a href={keep({ page: page - 1 })}>← Назад　</a>
              )}
              {page * 12 < list.length && (
                <a href={keep({ page: page + 1 })}>Далее →</a>
              )}
            </>
          )}
    </main>
  );
}
