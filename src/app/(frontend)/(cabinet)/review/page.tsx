import { History } from "../workspace/materials/History";
import { atLeast } from "@/access";
import { notFound, redirect } from "next/navigation";
import type { Where } from "payload";
import { changeIds } from "@/lib/applications";
import { CABINET } from "@/lib/cabinet";
import {
  proposalChanges,
  proposalSnapshot,
  storedSnapshot,
  type ProposalDiff,
} from "@/lib/proposals";
import {
  approvesDirectly,
  canConfirm,
  entityScope,
  summarizeApprovals,
  targetWorldIds,
} from "@/lib/approvals";
import {
  cardSelect,
  entityType,
  stageLabels,
} from "@/lib/entities";
import { session } from "../../session";
import { decide } from "./actions";
import { EntityView } from "./EntityView";
import { ProposalView } from "./ProposalView";
import s from "./review.module.css";
import { Chips, Crumbs, PageHead } from "../_ui/parts";

export const metadata = {
  title: "Очередь заявок · Маяк Междумирья",
  robots: { index: false },
};
export const dynamic = "force-dynamic";

/** Сколько карточек очереди на странице (совпадает с limit выборки). */
const PAGE_SIZE = 10;

const messages = {
  returned: "Материал возвращён автору. Комментарий сохранён.",
  approved: "Заявка переведена в «Одобрено».",
  canon: "Запись переведена в «Канон».",
  "bundle-canon": "Пакет заявок канонизирован целиком: все заявки пакета вошли в канон.",
  "bundle-returned": "Пакет заявок возвращён автору целиком. Комментарий сохранён.",
  forwarded:
    "Заявка одобрена и передана на согласование Кураторам затронутых миров.",
  "forwarded-keeper": "Заявка одобрена и передана Хранителю.",
  proposal: "Предложение применено к канонической записи. Изменённые поля записаны в её журнал.",
} as const;

const errors = {
  rights: "Для этого действия нужны права Администратора или Хранителя.",
  invalid: "Запрос не распознан. Обновите страницу и повторите.",
  denied: "Изменения не применены: запись вне ваших миров или уже недоступна.",
  bundle:
    "Запись входит в пакет заявок: решение принимается по пакету целиком, одной карточкой.",
  stale:
    "Канон изменился после создания предложения. Сверьте его с колонкой «Сейчас» и подтвердите применение галочкой.",
  targets:
    "У межмирового события не отмечены затронутые миры. Верните запись автору или попросите дополнить её в «Моих материалах».",
} as const;

const numId = (value: unknown): number =>
  typeof value === "object" && value
    ? Number((value as { id?: unknown }).id ?? 0)
    : Number(value);

export default async function Review({
  searchParams,
}: {
  searchParams: Promise<{
    page?: string;
    world?: string;
    entity?: string;
    application?: string;
    done?: string;
    error?: string;
  }>;
}) {
  const query = await searchParams;
  const { payload, user } = await session();
  if (!user) redirect("/login?next=/review");
  if (!atLeast(user, "curator")) notFound();

  const askedPage =
    typeof query.page === "string" && /^[1-9]\d{0,3}$/.test(query.page)
      ? Number(query.page)
      : 1;
  const worldSlug =
    typeof query.world === "string" ? query.world.slice(0, 80) : "";
  // Адресный переход из «Центра решений» (UI-02): ?entity=ID или ?application=ID.
  // Страница очереди вычисляется по месту карточки, якорь — в конце файла.
  const focusEntity =
    typeof query.entity === "string" && /^[1-9]\d{0,6}$/.test(query.entity)
      ? Number(query.entity)
      : 0;
  const focusApplication =
    typeof query.application === "string" &&
    /^[1-9]\d{0,6}$/.test(query.application)
      ? Number(query.application)
      : 0;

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
  const worldIds = worlds.docs.length ? worlds.docs.map((w) => w.id) : [-1];

  // Пакеты заявок: несколько заявок одним пакетом. Их заявки отдельными
  // карточками не показываем — решение одно на весь пакет.
  const bundles = await payload.find({
    collection: "applications",
    user,
    overrideAccess: false,
    draft: false,
    depth: 0,
    pagination: false,
    limit: 0,
    sort: "-submittedAt",
    where: {
      and: [
        { submittedAt: { not_equals: null } },
        { needsChanges: { not_equals: true } },
        { stage: { in: ["draft", "approved"] } },
        { world: { in: world ? [world.id] : worldIds } },
      ],
    },
    select: {
      title: true,
      note: true,
      world: true,
      author: true,
      changes: true,
      stage: true,
      submittedAt: true,
      createdAt: true,
      reviewLog: true,
    },
  });
  const bundledIds = bundles.docs.flatMap((row) => changeIds(row.changes));


  const conditions: Where[] = [
    { _status: { equals: "published" } },
    { needsChanges: { equals: false } },
    { stage: { in: ["draft", "approved"] } },
    { world: { in: worldIds } },
    { id: { not_in: bundledIds.length ? bundledIds : [-1] } },
  ];
  if (world) conditions.push({ world: { equals: world.id } });

  // Адресный переход из «Центра решений» (UI-02): ?entity=ID / ?application=ID.
  // Пакеты показываются только на первой странице, поэтому для пакета — страница 1;
  // для одиночной записи страницу ищем по её месту в том же порядке, что и очередь.
  let page = askedPage;
  let anchor = "";
  if (focusApplication) {
    page = 1;
    anchor = `application-${focusApplication}`;
  } else if (focusEntity) {
    const ordered = await payload.find({
      collection: "entities",
      user,
      overrideAccess: false,
      draft: false,
      where: { and: conditions },
      sort: "-createdAt",
      depth: 0,
      pagination: false,
      limit: 0,
      select: { stage: true },
    });
    const position = ordered.docs.findIndex((row) => row.id === focusEntity);
    if (position >= 0) {
      page = Math.floor(position / PAGE_SIZE) + 1;
      anchor = `entity-${focusEntity}`;
    }
  }
  if (anchor) {
    // Адрес без entity/application: повторного перенаправления не будет, а якорь
    // останется в адресной строке и браузер прокрутит к карточке.
    const to = new URLSearchParams();
    if (worldSlug) to.set("world", worldSlug);
    if (page > 1) to.set("page", String(page));
    const search = to.toString();
    redirect(`/review${search ? `?${search}` : ""}#${anchor}`);
  }

  const queue = await payload.find({
    collection: "entities",
    user,
    overrideAccess: false,
    draft: false,
    where: { and: conditions },
    sort: "-createdAt",
    depth: 1,
    limit: PAGE_SIZE,
    page,
    select: cardSelect,
  });

  // REV-01 — предложения к канону: для сравнения «Было / Предлагается / Сейчас» нужна
  // текущая версия записи-цели. Читаем её по правам Куратора: чужая запись не раскроется.
  const proposalDocs = queue.docs.filter((row) => row.proposalFor);
  const proposalTargetIds = [
    ...new Set(
      proposalDocs
        .map((row) =>
          typeof row.proposalFor === "object" && row.proposalFor
            ? ((row.proposalFor as { id?: number }).id ?? 0)
            : Number(row.proposalFor),
        )
        .filter((id) => Number.isSafeInteger(id) && id > 0),
    ),
  ];
  const proposalTargets = new Map<number, any>(
    proposalTargetIds.length
      ? (
          await payload.find({
            collection: "entities",
            user,
            overrideAccess: false,
            draft: false,
            depth: 1,
            limit: 0,
            pagination: false,
            where: { id: { in: proposalTargetIds } },
          })
        ).docs.map((doc) => [doc.id, doc])
      : [],
  );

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
  for (const row of bundles.docs) {
    const id = numId(row.author);
    if (Number.isSafeInteger(id) && id > 0) authorIds.push(id);
  }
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

  // Заявки, собранные в пакеты: полные документы — Куратор раскрывает каждую
  // заявку пакета и читает её так же, как одиночную.
  const bundledChangeIds = [
    ...new Set(bundles.docs.flatMap((row) => changeIds(row.changes))),
  ];
  const changeById = new Map<number, any>(
    bundledChangeIds.length
      ? (
          await payload.find({
            collection: "entities",
            user,
            overrideAccess: false,
            draft: false,
            depth: 1,
            limit: 0,
            pagination: false,
            where: { id: { in: bundledChangeIds } },
            select: cardSelect,
          })
        ).docs.map((doc) => [doc.id, doc])
      : [],
  );

  // Связанные записи заявок: показываем только те, что проверяющему доступны.
  // Названия читаем отдельным запросом — при выборке с depth они приходят без имён.
  const relatedIds = [
    ...new Set(
      [...queue.docs, ...changeById.values(), ...proposalTargets.values()]
        .flatMap((row) => row.related ?? [])
        .map((row: any) =>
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

  // REV-01 — сравнение каждого предложения очереди с каноном.
  const relatedNameOf = new Map<number, string>(
    [...relatedNames].map(([id, row]) => [id, row.name]),
  );
  const proposalViews = new Map<
    number,
    {
      targetName: string;
      targetHref: string | null;
      targetStamp: string;
      stale: boolean;
      diff: ProposalDiff;
    }
  >();
  for (const row of proposalDocs) {
    const targetId = numId(row.proposalFor);
    const target = proposalTargets.get(targetId) ?? null;
    const base = storedSnapshot(row.proposalBaseValues);
    const proposed = proposalSnapshot(row);
    const current = target ? proposalSnapshot(target) : base;
    const worldRef =
      target && typeof target.world === "object" && target.world
        ? target.world
        : null;
    proposalViews.set(row.id, {
      targetName: target?.name ?? base.name ?? "запись",
      targetHref:
        target && worldRef?.slug && target.slug
          ? `/worlds/${encodeURIComponent(worldRef.slug)}/${encodeURIComponent(target.slug)}`
          : null,
      targetStamp: String(target?.updatedAt ?? ""),
      stale:
        !!target &&
        String(target.updatedAt ?? "") !== String(row.proposalBase ?? ""),
      diff: proposalChanges(base, current, proposed, relatedNameOf),
    });
  }

  // Названия всех миров: в карточке межмировой записи видны затронутые миры,
  // а они могут быть не из числа миров, которые курирует проверяющий.
  const allWorlds = await payload.find({
    collection: "worlds",
    overrideAccess: true,
    draft: false,
    depth: 0,
    pagination: false,
    limit: 0,
    select: { name: true },
  });
  const worldNames = new Map<number, string>(
    allWorlds.docs.map((w) => [w.id, w.name]),
  );

  // Ход согласований межмировых записей очереди (v0.6.0): Куратору нужно
  // видеть, кто из затронутых миров уже согласился, а кто ещё думает.
  const crossIds = queue.docs
    .filter((entity) => entityScope(entity) === "crossworld")
    .map((entity) => entity.id);
  const approvalRows = crossIds.length
    ? (
        await payload.find({
          collection: "approvals",
          overrideAccess: true,
          draft: false,
          depth: 0,
          pagination: false,
          limit: 0,
          where: { entity: { in: crossIds } },
          sort: "createdAt",
        })
      ).docs
    : [];
  const approvalsByEntity = new Map<number, any[]>();
  for (const row of approvalRows) {
    const target = numId(row.entity);
    approvalsByEntity.set(target, [
      ...(approvalsByEntity.get(target) ?? []),
      row,
    ]);
  }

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

  const admin = atLeast(user, "admin");
  const pending = queue.totalDocs + (page === 1 ? bundles.totalDocs : 0);

  return (
    <main className={s.main}>
      <Crumbs />
      <PageHead
        title="Очередь заявок"
        lead="Проверьте материалы своего мира. После канонизации доступ к записи определяется её видимостью."
      />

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
          <Chips
            label="Фильтр по мирам"
            items={[
              {
                href: back({ world: "", page: 0 }),
                label: "Все миры",
                current: !world,
              },
              ...worlds.docs.map((item) => ({
                href: back({ world: item.slug ?? "", page: 0 }),
                label: item.name,
                current: item.slug === worldSlug,
              })),
            ]}
          />
        )}
      </div>

      {page === 1 &&
        bundles.docs.map((app) => {
          const ids = changeIds(app.changes);
          const appWorld = worlds.docs.find(
            (item) => item.id === numId(app.world),
          );
          const author = authorNames.get(numId(app.author)) ?? "Автор не указан";
          const created = new Date(app.submittedAt ?? app.createdAt).toLocaleDateString(
            "ru-RU",
            { timeZone: "UTC", day: "numeric", month: "long", year: "numeric" },
          );
          return (
            <article
              className={s.card}
              key={`bundle-${app.id}`}
              id={`application-${app.id}`}
            >
              <div className={s.meta}>
                <span>
                  <b aria-hidden="true">▤</b> Пакет заявок
                </span>
                <span>{appWorld?.name ?? "Мир не указан"}</span>
                <span>Заявок в пакете: {ids.length}</span>
                <span className={s.stage} data-stage={app.stage}>
                  {stageLabels[app.stage]}
                </span>
              </div>

              <h2>{app.title}</h2>
              <p className={s.by}>
                {author} · {created}
              </p>
              {app.note && <p className={s.summary}>{app.note}</p>}

              <div className={s.changes}>
                <small>Заявки в пакете · раскройте, чтобы прочитать</small>
                {ids.map((entityId) => {
                  const entity = changeById.get(entityId);
                  if (!entity)
                    return (
                      <p key={entityId} className={s.summary}>
                        Заявка №{entityId} недоступна.
                      </p>
                    );
                  const info = entityType(entity.type);
                  return (
                    <details key={entityId} className={s.change}>
                      <summary>
                        <span aria-hidden="true">{info?.glyph ?? "·"}</span>{" "}
                        {entity.name} <i>· {info?.singular ?? "Запись"}</i>
                      </summary>
                      <div className={s.changeBody}>
                        <EntityView
                          entity={entity}
                          author={
                            authorNames.get(numId(entity.author)) ?? author
                          }
                          relatedNames={relatedNames}
                          worldNames={worldNames}
                        />
                        <History value={entity.reviewLog} />
                        {admin && (
                          <a
                            className={s.link}
                            href={`/admin/collections/entities/${entity.id}`}
                          >
                            Открыть в админ-панели ↗
                          </a>
                        )}
                      </div>
                    </details>
                  );
                })}
              </div>

              <History value={app.reviewLog} />
              <details className={s.body}>
                <summary>Вернуть пакет на доработку</summary>
                <form action={decide} className={s.feedback}>
                  <input type="hidden" name="application" value={app.id} />
                  <input type="hidden" name="back" value={back()} />
                  <input type="hidden" name="intent" value="return" />
                  <label>
                    Что нужно исправить во всём пакете?
                    <textarea name="reason" rows={4} required maxLength={2000} />
                  </label>
                  <button className={s.secondary}>Отправить автору</button>
                </form>
              </details>
              <div className={s.actions}>
                <form action={decide}>
                  <input type="hidden" name="application" value={app.id} />
                  <input type="hidden" name="back" value={back()} />
                  <button className={s.primary}>
                    {admin
                      ? "Одобрить и канонизировать пакет"
                      : "Канонизировать пакет"}
                  </button>
                </form>
                {admin && (
                  <a
                    className={s.link}
                    href={`/admin/collections/applications/${app.id}`}
                  >
                    Открыть в админ-панели ↗
                  </a>
                )}
              </div>
            </article>
          );
        })}

      {queue.docs.map((entity) => {
        // v0.6.0 — порядок решения зависит от масштаба записи.
        const pv = proposalViews.get(entity.id);
        const scope = entityScope(entity);
        const cross = scope !== "world";
        const appRows = approvalsByEntity.get(entity.id) ?? [];
        const summary = summarizeApprovals(appRows);
        const targets = targetWorldIds(entity);
        const waitingFinal = cross && entity.stage === "approved";
        // v0.6.2 — Администратор и Хранитель (мультивселенскую запись — только
        // Хранитель) решают сами: согласование затронутых миров не обязательно.
        const direct = cross && approvesDirectly(scope, user);
        let canDecide = true;
        let actionText = admin
          ? "Одобрить и канонизировать"
          : "Канонизировать";
        let waitText = "";
        if (pv) {
          // REV-01: предложение утверждает Куратор мира; масштаб у предложения всегда мир.
          actionText = "Утвердить предложение";
        } else if (cross && !waitingFinal) {
          if (direct) {
            actionText = "Одобрить и канонизировать";
          } else if (scope === "crossworld" && !targets.length) {
            canDecide = false;
            waitText =
              "У записи не отмечены затронутые миры. Верните её автору на доработку или попросите дополнить в «Моих материалах».";
          } else {
            actionText =
              scope === "multiverse"
                ? "Одобрить и передать Хранителю"
                : "Одобрить и передать на согласование";
          }
        } else if (waitingFinal) {
          if (scope === "multiverse") {
            if (atLeast(user, "lorekeeper")) {
              actionText = "Утвердить и канонизировать";
            } else {
              canDecide = false;
              waitText =
                "Запись одобрена Куратором мира и ждёт утверждения Хранителя.";
            }
          } else if (!canConfirm(entity, user)) {
            canDecide = false;
            waitText = !summary.ready
              ? `Запись одобрена Куратором мира, ждёт согласования Кураторов затронутых миров: согласовали ${summary.agreed} из ${summary.total}.`
              : "Затронутые миры согласовали изменения — запись ждёт утверждения Администратора или Хранителя.";
          } else {
            actionText = "Утвердить и канонизировать";
          }
        }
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
        return (
          <article
            className={s.card}
            key={entity.id}
            id={`entity-${entity.id}`}
          >
            <EntityView
              entity={entity}
              author={author}
              relatedNames={relatedNames}
              worldNames={worldNames}
              approvals={appRows}
            />

            {pv && (
              <ProposalView
                targetName={pv.targetName}
                targetHref={pv.targetHref}
                stale={pv.stale}
                diff={pv.diff}
              />
            )}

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
              {canDecide ? (
                <form action={decide}>
                  <input type="hidden" name="id" value={entity.id} />
                  <input type="hidden" name="stamp" value={entity.updatedAt} />
                  <input type="hidden" name="back" value={back()} />
                  {pv?.stale && (
                    <>
                      <input
                        type="hidden"
                        name="reconcile"
                        value={pv.targetStamp}
                      />
                      <label className={s.reconcile}>
                        <input
                          type="checkbox"
                          name="reconcileConfirm"
                          value="1"
                          required
                        />{" "}
                        Сверить с текущей версией канона и применить
                      </label>
                    </>
                  )}
                  <button className={s.primary}>{actionText}</button>
                </form>
              ) : (
                <p className={s.summary}>{waitText}</p>
              )}
              {admin && (
                <a
                  className={s.link}
                  href={`/admin/collections/entities/${entity.id}`}
                >
                  Открыть в админ-панели ↗
                </a>
              )}
            </div>
          </article>
        );
      })}

      {!queue.docs.length && !(page === 1 && bundles.totalDocs > 0) && (
        <section className={s.empty}>
          {!worlds.docs.length ? (
            <>
              <h2>Курируемых миров пока нет</h2>
              <p>
                Заявки на рассмотрение приходят из миров, где вы Куратор.
                Назначения — в разделе «Мои миры».
              </p>
              <a className={s.primary} href={CABINET.worlds}>
                Мои миры
              </a>
            </>
          ) : world ? (
            <>
              <h2>В этом мире нет заявок</h2>
              <p>
                Заявок, ожидающих решения в мире «{world.name}», нет. Новые
                появятся здесь автоматически.
              </p>
              <a
                className={s.primary}
                href={back({ world: "", page: 0 })}
              >
                Показать все миры
              </a>
            </>
          ) : (
            <>
              <h2>Очередь пуста</h2>
              <p>
                Заявок, ожидающих решения, нет. Новые появятся здесь
                автоматически.
              </p>
              <a className={s.primary} href={CABINET.summary}>
                Сводка миров
              </a>
            </>
          )}
          {page > 1 && (
            <a className={s.link} href={back({ page: 0 })}>
              К первой странице
            </a>
          )}
        </section>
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
