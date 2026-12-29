import { notFound, redirect } from "next/navigation";
import { RichText } from "@payloadcms/richtext-lexical/react";
import { atLeast } from "@/access";
import { entityType, visibilityLabels } from "@/lib/entities";
import { CABINET } from "@/lib/cabinet";
import { changeIds, packageState } from "@/lib/applications";
import { mediaAlt, mediaUrl } from "@/lib/media";
import { richJson } from "@/lib/richDoc";
import { session } from "../../../session";
import { Editor } from "./Editor";
import { History } from "./History";
import { DeleteButton } from "./DeleteButton";
import { canonChoices, labels, state, worldsFor, path } from "./model";
import s from "./desk.module.css";
import c from "../../cabinet.module.css";
import { Chips, Crumbs, PageHead, Tabs } from "../../_ui/parts";

export const dynamic = "force-dynamic";
export const metadata = {
  title: "Мои заявки · Маяк Междумирье",
  robots: { index: false },
};

const status = { ...labels, draft: "Черновик" };

/** Статусы одиночных заявок: запись канона — уже не заявка, её здесь не показываем. */
const singleLabels = {
  draft: labels.draft,
  waiting: labels.waiting,
  revision: labels.revision,
  approved: labels.approved,
};

const refId = (value: unknown): number =>
  typeof value === "object" && value
    ? Number((value as { id?: unknown }).id ?? 0)
    : Number(value);

const idOf = (value: unknown): number => {
  const id = Number(
    typeof value === "object" && value ? (value as { id?: unknown }).id : value,
  );
  return Number.isSafeInteger(id) && id > 0 ? id : 0;
};

const shortDate = (value: unknown) => {
  const date = new Date(String(value ?? ""));
  return Number.isNaN(date.getTime())
    ? ""
    : date.toLocaleDateString("ru-RU", {
        timeZone: "UTC",
        day: "numeric",
        month: "short",
        year: "numeric",
      });
};

/** Комментарий Куратора у заявки, возвращённой на доработку. */
const revisionComment = (app: any) => {
  const log: any[] = Array.isArray(app.reviewLog) ? app.reviewLog : [];
  const last = [...log]
    .reverse()
    .find((row: any) => row?.action === "Возврат на доработку");
  return String(last?.note ?? "");
};

export default async function Materials({
  searchParams,
}: {
  searchParams: Promise<{
    id?: string;
    new?: string;
    proposal?: string;
    tab?: string;
    sent?: string;
    published?: string;
    world?: string;
  }>;
}) {
  const { payload, user } = await session();
  if (!user) redirect("/login?next=/workspace");
  if (!atLeast(user, "gm")) notFound();
  const q = await searchParams;

  // Старые адреса: «Новая запись» и «Предложить изменение» теперь открывают единую форму заявки.
  if (q.new) {
    const world = q.new !== "choose" && /^[1-9]\d{0,6}$/.test(q.new) ? q.new : "";
    redirect(world ? `${CABINET.create}?world=${world}` : CABINET.create);
  }
  if (q.proposal && /^[1-9]\d{0,6}$/.test(q.proposal))
    redirect(`${CABINET.create}?edit=${q.proposal}`);

  const worlds = await worldsFor(payload, user);
  const worldName = new Map<number, string>(worlds.map((w) => [w.id, w.name]));

  // Все мои записи (для одиночных заявок-записей и для карточки ?id=).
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

  const applications = (
    await payload.find({
      collection: "applications",
      user,
      overrideAccess: false,
      draft: false,
      depth: 0,
      pagination: false,
      limit: 0,
      sort: "-updatedAt",
      where: { author: { equals: user.id } },
    })
  ).docs as any[];

  // Запись, которая входит в заявку, отдельно не показываем — она внутри заявки.
  const bundled = new Set<number>(
    applications.flatMap((a) => changeIds(a.changes)),
  );
  // v0.6.24 — в «Одиночных заявках» только то, что ещё в работе: записи канона — не заявки
  // (раньше сюда попадали и новые записи, опубликованные напрямую, и старые записи канона).
  const single = docs.filter(
    (e) => !bundled.has(Number(e.id)) && state(e) !== "canon",
  );

  // «Мои заявки»: сначала те, что требуют действия, затем остальные.
  // v0.6.18: у пакета своего статуса нет — состояние считается по его заявкам.
  const docById = new Map<number, any>(
    docs.map((d: any) => [Number(d.id), d]),
  );
  const appRows = (a: any) =>
    changeIds(a.changes)
      .map((id) => docById.get(id))
      .filter(Boolean) as any[];
  const stateOf = (a: any) => {
    const rows = appRows(a);
    return rows.length ? packageState(rows) : "canon";
  };
  const grouped = {
    revision: applications.filter((a) => stateOf(a) === "revision"),
    waiting: applications.filter((a) => stateOf(a) === "waiting"),
    draft: applications.filter((a) => stateOf(a) === "draft"),
    approved: applications.filter((a) => stateOf(a) === "approved"),
    canon: applications.filter((a) => stateOf(a) === "canon"),
  };

  const tab = q.tab && Object.hasOwn(singleLabels, q.tab) ? q.tab : "all";
  const legacy = single.filter((e) => tab === "all" || state(e) === tab);
  const worldId = worlds.find((w) => String(w.id) === q.world)?.id ?? 0;

  const worldOf = (e: { world: unknown }) => refId(e.world);

  // ---------- Карточка одиночной заявки (старые записи вне заявок) ----------
  const selected = q.id ? docs.find((e) => String(e.id) === q.id) : undefined;
  if (q.id && !selected) notFound();
  const item = selected
    ? await payload
        .findByID({
          collection: "entities",
          id: selected.id,
          depth: 0,
          user,
          overrideAccess: false,
          draft: true,
        })
        .catch(() => null)
    : null;
  if (selected && (!item || item.author !== user.id)) notFound();

  if (item) {
    const pictureRef = item.image;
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
    const world = worlds.find((w) => w.id === item.world);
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
        ).docs.map((w) => ({ id: Number(w.id), name: String(w.name ?? "") }))
      : [];
    const edit = world && ["draft", "revision"].includes(state(item));
    const linkedIds = (item.related ?? [])
      .map((row: any) => idOf(row?.entity))
      .filter((id: number) => id > 0);
    const choices: { id: number; name: string; type: string }[] =
      edit && world
        ? await canonChoices(payload, user, world.id, item.id)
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
      names.set(Number(doc.id), {
        name: String(doc.name ?? ""),
        type: String(doc.type ?? ""),
      });
    const links = (item.related ?? [])
      .map((row: any) => {
        const entity = idOf(row?.entity);
        return {
          entity,
          label: String(row?.label ?? ""),
          name: names.get(entity)?.name ?? `Запись №${entity}`,
        };
      })
      .filter((l: any) => l.entity > 0);
    const granted =
      state(item) === "revision"
        ? (() => {
            const log: any[] = Array.isArray(item.reviewLog)
              ? item.reviewLog
              : [];
            const last = [...log]
              .reverse()
              .find((row: any) => row?.action === "Возврат на доработку");
            return String(last?.note ?? "");
          })()
        : "";

    // Заметки записи: Мастерская — команде мира, Секретная — Куратору мира и выше, Тайна — Хранителю.
    const noteAccess = {
      gm: Boolean(world?.job),
      secret: atLeast(user, "admin") || world?.job === "Куратор",
      owner: user.role === "lorekeeper",
    };

    return (
      <main className={s.main}>
        <Crumbs />
        <PageHead
          title="Карточка заявки"
          lead="Запись вне общей заявки: одна запись — одна заявка. Отправить её можно кнопкой под формой."
          actions={
            <a className={c.btnGhost} href={path}>
              ← К моим заявкам
            </a>
          }
        />
        <section className={s.card}>
          <small>
            {world?.name ?? "Архив"} · {status[state(item)]}
          </small>
          <h2>{item.name}</h2>
          {granted && (
            <p className={s.flag} role="status">
              Комментарий Куратора: {granted}
            </p>
          )}
          <History value={item.reviewLog} />
          {edit && world ? (
            <Editor
              key={`id:${item.id}`}
              world={world.id}
              auto={world.job !== "Мастер"}
              owner={user.role === "lorekeeper"}
              canCode={atLeast(user, "curator")}
              canMultiverse={atLeast(user, "admin")}
              worlds={scopeWorlds}
              choices={choices}
              notes={noteAccess}
              initial={{
                id: item.id,
                name: item.name,
                stamp: item.updatedAt,
                type: item.type,
                visibility: item.visibility,
                summary: item.summary ?? "",
                body: richJson(item.body),
                gameDate: item.gameDate
                  ? String(item.gameDate).slice(0, 10)
                  : "",
                scope:
                  item.scope ?? (item.affectsWorlds ? "crossworld" : "world"),
                affectedWorlds: (item.affectedWorlds ?? [])
                  .map((w: any) => refId(w))
                  .filter((id: number) => id > 0),
                tags: (item.tags ?? []).map((t: any) => t.tag).join(", "),
                code: item.code ?? "",
                related: links.map((l) => ({ entity: l.entity, label: l.label })),
                picture: picture
                  ? {
                      id: picture.id,
                      url: mediaUrl(picture as any) ?? "",
                      alt: picture.alt ?? "",
                    }
                  : null,
                ...(noteAccess.gm ? { gmNotes: richJson(item.gmNotes) } : {}),
                ...(noteAccess.secret
                  ? { curatorNotes: richJson(item.curatorNotes) }
                  : {}),
                ...(noteAccess.owner
                  ? { ownerNotes: richJson(item.ownerNotes) }
                  : {}),
              }}
            />
          ) : (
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
              {world &&
                item.slug &&
                state(item) === "canon" &&
                !item.proposalFor && (
                  <p>
                    <a
                      href={`/worlds/${encodeURIComponent(world.slug)}/${encodeURIComponent(item.slug)}`}
                    >
                      В энциклопедию →
                    </a>
                  </p>
                )}
            </>
          )}
        </section>
      </main>
    );
  }

  // ---------- Список: заявки и одиночные записи ----------
  const hasAnything =
    applications.length > 0 || single.length > 0;

  return (
    <main className={s.main}>
      <Crumbs />
      <PageHead
        title="Мои заявки"
        lead="Ваши заявки и одиночные записи. Новые записи и правки записей канона создаются одной кнопкой «Создать» — в заявке может быть сколько угодно изменений."
        actions={
          worlds.length > 0 ? (
            <a
              className={c.btn}
              href={`${CABINET.create}?world=${
                worlds.length === 1 ? worlds[0].id : ""
              }`}
            >
              ＋ Новая заявка
            </a>
          ) : undefined
        }
      />
      {q.published === "1" && (
        <p className={s.banner} role="status">
          Изменения применены к канону. Запись обновлена в энциклопедии.
        </p>
      )}
      {q.sent === "1" && (
        <p className={s.banner} role="status">
          Заявка отправлена Куратору — все её изменения ушли на рассмотрение
          вместе.
        </p>
      )}

      {!hasAnything && (
        <section className={s.card}>
          <h2>Здесь появятся ваши заявки</h2>
          <p>
            {worlds.length
              ? "Нажмите «＋ Новая заявка»: добавьте новые записи или правки к записям канона, сохраните черновик и отправьте Куратору."
              : "Для заявок нужно назначение в опубликованном мире — попросите Куратора мира назначить вас Мастером."}
          </p>
        </section>
      )}

      {applications.length > 0 && (
        <>
          <h2 className={s.filterTitle}>Заявки</h2>
          {(
            [
              ["revision", "На доработке"],
              ["waiting", "На рассмотрении"],
              ["draft", "Черновики"],
              ["approved", "Одобрено"],
            ] as const
          ).map(([key, title]) => {
            const rows = grouped[key];
            if (!rows.length) return null;
            return (
              <section key={key}>
                <p className={s.flag}>
                  {title} · {rows.length}
                </p>
                {rows.map((app) => {
                  const st = stateOf(app);
                  const worldIdOfApp = refId(app.world);
                  const count = changeIds(app.changes).length;
                  const comment = st === "revision" ? revisionComment(app) : "";
                  return (
                    <section
                      className={s.card}
                      data-state={st}
                      key={app.id}
                    >
                      <small>
                        {title} ·{" "}
                        {worldName.get(worldIdOfApp) ?? "Архив"} ·{" "}
                        {count} {pluralChanges(count)}
                      </small>
                      <h2>
                        <a href={`${CABINET.create}?app=${app.id}`}>
                          {count >= 2
                            ? `Пакет · ${count} ${pluralChanges(count)}`
                            : (appRows(app)[0]?.name ?? "Заявка")}
                        </a>
                      </h2>
                      <p>
                        {st === "draft"
                          ? "Черновик сохраняется сам, пока вы вносите изменения. Отправьте его, когда закончите."
                          : st === "revision"
                            ? "Куратор вернул заявку на доработку — исправьте изменения и отправьте снова."
                            : st === "waiting"
                              ? "Заявка у Куратора. После возврата на доработку её снова можно править."
                              : st === "approved"
                                ? "Изменения одобрены и скоро попадут в канон."
                                : "Заявка в каноне — все её изменения вступили в силу."}
                      </p>
                      {comment && (
                        <p className={s.flag} role="status">
                          Комментарий Куратора: {comment}
                        </p>
                      )}
                      <p>
                        Изменено {shortDate(app.updatedAt)} ·{" "}
                        <a href={`${CABINET.create}?app=${app.id}`}>
                          {st === "waiting" || st === "approved" || st === "canon"
                            ? "Открыть заявку"
                            : "Продолжить работу"}
                        </a>
                      </p>
                    </section>
                  );
                })}
              </section>
            );
          })}
        </>
      )}

      {single.length > 0 && (
        <>
          <h2 className={s.filterTitle}>Одиночные заявки</h2>
          <p className={s.hint}>
            Записи, созданные до единой формы: одна запись — одна заявка. Их
            по-прежнему можно открыть, дописать и отправить по одной.
          </p>
          <Tabs
            label="Статусы одиночных заявок"
            items={Object.entries({ all: "Все", ...singleLabels }).map(([k, v]) => ({
              href: `${path}${k === "all" ? "" : `?tab=${k}`}`,
              label: `${v} (${
                k === "all"
                  ? single.length
                  : single.filter((e) => state(e) === k).length
              })`,
              current: tab === k,
            }))}
          />
          {worlds.length > 1 && (
            <Chips
              label="Миры"
              items={[
                {
                  href: `${path}${tab === "all" ? "" : `?tab=${tab}`}`,
                  label: "Все миры",
                  current: !worldId,
                },
                ...worlds.map((w) => ({
                  href: `${path}?${tab === "all" ? "" : `tab=${tab}&`}world=${w.id}`,
                  label: w.name,
                  count: single.filter((e) => worldOf(e) === w.id).length,
                  current: worldId === w.id,
                })),
              ]}
            />
          )}
          {!legacy.length && (
            <section className={s.card}>
              <h2>В этом разделе пока пусто</h2>
            </section>
          )}
          {legacy
            .filter((e) => !worldId || worldOf(e) === worldId)
            .slice(0, 60)
            .map((e) => (
              <section className={s.card} data-state={state(e)} key={e.id}>
                <small>
                  {status[state(e)]} ·{" "}
                  {worldName.get(worldOf(e)) ?? "Архив"}
                </small>
                <h2>
                  <a href={`${path}?id=${e.id}`}>{e.name}</a>
                </h2>
                <p>
                  {entityType(e.type)?.singular} ·{" "}
                  {visibilityLabels[e.visibility]} ·{" "}
                  {shortDate(e.updatedAt)}
                </p>
                {e.needsChanges && e.id && (
                  <p className={s.flag}>Возвращена Куратором на доработку</p>
                )}
                {e.summary && <p>{String(e.summary).slice(0, 210)}</p>}
              </section>
            ))}
        </>
      )}
    </main>
  );
}

function pluralChanges(count: number) {
  const mod10 = count % 10;
  const mod100 = count % 100;
  if (mod10 === 1 && mod100 !== 11) return "изменение";
  if (mod10 >= 2 && mod10 <= 4 && (mod100 < 12 || mod100 > 14))
    return "изменения";
  return "изменений";
}
