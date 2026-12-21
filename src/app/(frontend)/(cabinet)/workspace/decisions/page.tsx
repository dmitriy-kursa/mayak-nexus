import { notFound, redirect } from "next/navigation";
import type { Where } from "payload";
import { atLeast } from "@/access";
import { CABINET, decisionsHref, reviewHref } from "@/lib/cabinet";
import { decisionLists } from "@/lib/cabinetCounts";
import { changeIds } from "@/lib/applications";
import { entityType, stageLabels } from "@/lib/entities";
import { session } from "../../../session";
import s from "../workspace.module.css";
import { Chips, Crumbs, PageHead } from "../../_ui/parts";

export const metadata = {
  title: "Центр решений · Маяк Междумирье",
  robots: { index: false },
};
export const dynamic = "force-dynamic";

const idOf = (value: unknown): number => {
  const id = Number(
    typeof value === "object" && value ? (value as { id?: unknown }).id : value,
  );
  return Number.isSafeInteger(id) && id > 0 ? id : 0;
};

/**
 * UI-02 · «Центр решений» — одно место, где видно все решения, ожидающие
 * ответа Куратора: заявки по одной, пакеты заявок и согласования. Счётчики
 * берутся из тех же условий, что у `/review` и `/workspace/approvals`, а каждая
 * строка ведёт к нужной карточке решения.
 */
export default async function Decisions({
  searchParams,
}: {
  searchParams: Promise<{ world?: string }>;
}) {
  const query = await searchParams;
  const { payload, user } = await session();
  if (!user) redirect("/login?next=/workspace/decisions");
  if (!atLeast(user, "curator")) notFound();

  const admin = atLeast(user, "admin");
  // Та же область миров, что у очереди заявок и согласований.
  const scope = admin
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

  const worldSlug =
    typeof query.world === "string" ? query.world.slice(0, 80) : "";
  const world = worlds.docs.find((item) => item.slug === worldSlug);
  if (worldSlug && !world) notFound();

  const worldIds = world
    ? [world.id]
    : worlds.docs.length
      ? worlds.docs.map((w) => w.id)
      : [-1];
  const worldNames = new Map<number, string>(
    worlds.docs.map((w) => [w.id, w.name]),
  );
  const worldSlugs = new Map<number, string>(
    worlds.docs.map((w) => [w.id, w.slug ?? ""]),
  );

  let data: Awaited<ReturnType<typeof decisionLists>> | null = null;
  try {
    data = await decisionLists(payload, user, worldIds);
  } catch {
    data = null;
  }

  const single = data?.single ?? [];
  const bundles = data?.bundles ?? [];
  const approvals = data?.approvals ?? [];
  const total = single.length + bundles.length + approvals.length;

  // Имена авторов и записи согласований — отдельными запросами.
  const authorIds = new Set<number>();
  for (const row of [...single, ...bundles]) {
    const id = idOf(row.author);
    if (id) authorIds.add(id);
  }
  const approvalEntityIds = [
    ...new Set(
      approvals.map((row) => idOf(row.entity)).filter((id) => id > 0),
    ),
  ];
  let approvalEntities: any[] = [];
  if (approvalEntityIds.length) {
    try {
      approvalEntities = (
        await payload.find({
          collection: "entities",
          user,
          overrideAccess: false,
          draft: false,
          depth: 0,
          pagination: false,
          limit: 0,
          where: { id: { in: approvalEntityIds } },
          select: { name: true, type: true, stage: true, author: true, world: true },
        })
      ).docs;
    } catch {
      approvalEntities = [];
    }
  }
  const approvalEntityById = new Map<number, any>(
    approvalEntities.map((e) => [e.id, e]),
  );
  for (const row of approvalEntities) {
    const id = idOf(row.author);
    if (id) authorIds.add(id);
  }
  const authorNames = new Map<number, string>(
    authorIds.size
      ? (
          await payload
            .find({
              collection: "users",
              overrideAccess: true,
              depth: 0,
              pagination: false,
              limit: 0,
              where: { id: { in: [...authorIds] } },
              select: { displayName: true },
            })
            .catch(() => ({ docs: [] as any[] }))
        ).docs.map((person: any) => [person.id, person.displayName ?? ""])
      : [],
  );

  return (
    <main className={s.main}>
      <Crumbs items={[{ label: "Центр решений" }]} />
      <PageHead
        kicker={admin ? "Модерация архива" : "Модерация своих миров"}
        title="Центр решений"
        lead="Все решения, которые ждут вашего ответа: заявки по одной, пакеты заявок и согласования. Каждая строка ведёт к нужной карточке."
      />

      {worlds.docs.length > 1 && (
        <Chips
          label="Фильтр по мирам"
          items={[
            {
              href: CABINET.decisions,
              label: "Все миры",
              current: !world,
            },
            ...worlds.docs.map((item) => ({
              href: decisionsHref(item.slug ?? ""),
              label: item.name,
              current: item.slug === worldSlug,
            })),
          ]}
        />
      )}

      {data === null ? (
        <p className={s.fail} role="alert">
          Не удалось загрузить решения. Это не пустой список — обновите страницу.
        </p>
      ) : total === 0 ? (
        <section className={s.panel}>
          <h2>{world ? "В этом мире всё рассмотрено" : "Всё рассмотрено"}</h2>
          <p>
            {world
              ? "Заявок и согласований, ожидающих вашего ответа в этом мире, нет."
              : "Заявок и согласований, ожидающих вашего ответа, нет. Они появятся здесь, когда авторы отправят материалы."}
          </p>
          <div className={s.links}>
            {world && <a href={CABINET.decisions}>Показать все миры</a>}
            <a href={CABINET.queue}>Очередь заявок</a>
            <a href={CABINET.summary}>Сводка миров</a>
          </div>
        </section>
      ) : (
        <>
          <div className={s.counters}>
            {single.length > 0 && (
              <a href="#single">
                Заявки по одной <b>{single.length}</b>
              </a>
            )}
            {bundles.length > 0 && (
              <a href="#bundles">
                Пакеты заявок <b>{bundles.length}</b>
              </a>
            )}
            {approvals.length > 0 && (
              <a href="#approvals">
                Согласования <b>{approvals.length}</b>
              </a>
            )}
          </div>

          {single.length > 0 && (
            <section
              className={s.panel}
              id="single"
              aria-labelledby="single-title"
            >
              <h2 id="single-title">
                Заявки по одной <span>· {single.length}</span>
              </h2>
              <ul className={s.queue}>
                {single.map((entity: any) => {
                  const info = entityType(entity.type);
                  const author = authorNames.get(idOf(entity.author)) ?? "";
                  const slug = worldSlugs.get(idOf(entity.world)) ?? "";
                  return (
                    <li key={entity.id}>
                      <div className={s.line}>
                        <span>
                          <b aria-hidden="true">{info?.glyph}</b>{" "}
                          <a
                            href={reviewHref({
                              world: slug,
                              entity: entity.id,
                            })}
                          >
                            {entity.name}
                          </a>
                        </span>
                        <small>
                          {worldNames.get(idOf(entity.world)) ?? "Мир"}
                          {` · ${info?.singular ?? "Запись"}`}
                          {entity.code ? ` · ${entity.code}` : ""}
                          {author ? ` · ${author}` : ""}
                        </small>
                        <span className={s.badge} data-stage={entity.stage}>
                          {stageLabels[entity.stage as keyof typeof stageLabels] ??
                            entity.stage}
                        </span>
                        {entity.affectsWorlds && (
                          <span className={s.flag}>
                            Затрагивает другие миры
                          </span>
                        )}
                      </div>
                    </li>
                  );
                })}
              </ul>
            </section>
          )}

          {bundles.length > 0 && (
            <section
              className={s.panel}
              id="bundles"
              aria-labelledby="bundles-title"
            >
              <h2 id="bundles-title">
                Пакеты заявок <span>· {bundles.length}</span>
              </h2>
              <ul className={s.queue}>
                {bundles.map((app: any) => {
                  const author = authorNames.get(idOf(app.author)) ?? "";
                  const slug = worldSlugs.get(idOf(app.world)) ?? "";
                  return (
                    <li key={app.id}>
                      <div className={s.line}>
                        <span>
                          <b aria-hidden="true">▤</b>{" "}
                          <a
                            href={reviewHref({
                              world: slug,
                              application: app.id,
                            })}
                          >
                            {app.title}
                          </a>
                        </span>
                        <small>
                          {worldNames.get(idOf(app.world)) ?? "Мир"}
                          {` · Заявок в пакете: ${changeIds(app.changes).length}`}
                          {author ? ` · ${author}` : ""}
                        </small>
                        <span className={s.badge} data-stage={app.stage}>
                          {stageLabels[app.stage as keyof typeof stageLabels] ??
                            app.stage}
                        </span>
                      </div>
                    </li>
                  );
                })}
              </ul>
            </section>
          )}

          {approvals.length > 0 && (
            <section
              className={s.panel}
              id="approvals"
              aria-labelledby="approvals-title"
            >
              <h2 id="approvals-title">
                Согласования <span>· {approvals.length}</span>
              </h2>
              <ul className={s.queue}>
                {approvals.map((row: any) => {
                  const entity = approvalEntityById.get(idOf(row.entity));
                  const info = entity ? entityType(entity.type) : undefined;
                  const author = entity
                    ? authorNames.get(idOf(entity.author)) ?? ""
                    : "";
                  return (
                    <li key={row.id}>
                      <div className={s.line}>
                        <span>
                          <b aria-hidden="true">{info?.glyph ?? "◇"}</b>{" "}
                          <a href={`${CABINET.approvals}#approval-${row.id}`}>
                            {entity?.name ?? "Запись недоступна"}
                          </a>
                        </span>
                        <small>
                          {worldNames.get(idOf(row.world)) ?? "Мир"}
                          {` · Согласование`}
                          {author ? ` · ${author}` : ""}
                        </small>
                        {entity?.stage && (
                          <span className={s.badge} data-stage={entity.stage}>
                            {stageLabels[
                              entity.stage as keyof typeof stageLabels
                            ] ?? entity.stage}
                          </span>
                        )}
                      </div>
                    </li>
                  );
                })}
              </ul>
            </section>
          )}
        </>
      )}
    </main>
  );
}
