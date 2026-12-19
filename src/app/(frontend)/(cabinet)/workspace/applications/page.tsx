import { notFound, redirect } from "next/navigation";
import { atLeast } from "@/access";
import { CABINET } from "@/lib/cabinet";
import {
  applicationState,
  applicationStateLabels,
  changeIds,
  editableEntity,
} from "@/lib/applications";
import { entityType } from "@/lib/entities";
import { session } from "../../../session";
import { worldsFor } from "../materials/model";
import { History } from "../materials/History";
import {
  createApplication,
  removeApplication,
  sendApplication,
} from "./actions";
import s from "../workspace.module.css";
import c from "../../cabinet.module.css";
import { Crumbs, PageHead } from "../../_ui/parts";

export const metadata = {
  title: "Пакеты заявок · Маяк Междумирья",
  robots: { index: false },
};
export const dynamic = "force-dynamic";

const messages = {
  created: "Пакет собран. Проверьте заявки и отправьте его Куратору.",
  sent: "Пакет отправлен Куратору — все его заявки ушли на рассмотрение вместе.",
  removed: "Пакет удалён. Записи остались в «Моих материалах».",
} as const;

const errors = {
  invalid:
    "Проверьте поля: название пакета, мир и хотя бы одна ваша заявка из этого мира.",
  rights:
    "Для пакетов нужны права ведущего. Войдите под своей учётной записью.",
  denied:
    "Не получилось: запись уже в другом пакете, на рассмотрении или вне ваших миров.",
} as const;

const idOf = (value: unknown): number =>
  typeof value === "object" && value
    ? Number((value as { id?: unknown }).id ?? 0)
    : Number(value);

export default async function ApplicationsPage({
  searchParams,
}: {
  searchParams: Promise<{ done?: string; error?: string }>;
}) {
  const query = await searchParams;
  const { payload, user } = await session();
  if (!user) redirect("/login?next=/workspace/applications");
  if (!atLeast(user, "gm")) notFound();

  const worlds = await worldsFor(payload, user);
  const worldIds = worlds.map((w) => w.id);

  const mine = worldIds.length
    ? (
        await payload.find({
          collection: "entities",
          user,
          overrideAccess: false,
          draft: true,
          depth: 0,
          pagination: false,
          limit: 0,
          sort: "-updatedAt",
          where: {
            and: [
              { author: { equals: user.id } },
              { world: { in: worldIds } },
            ],
          },
          select: {
            name: true,
            type: true,
            world: true,
            _status: true,
            needsChanges: true,
          },
        })
      ).docs
    : [];

  const applications = worldIds.length
    ? (
        await payload.find({
          collection: "applications",
          user,
          overrideAccess: false,
          draft: false,
          depth: 0,
          pagination: false,
          limit: 0,
          sort: "-updatedAt",
          where: {
            and: [
              { author: { equals: user.id } },
              { world: { in: worldIds } },
            ],
          },
          select: {
            title: true,
            note: true,
            world: true,
            stage: true,
            needsChanges: true,
            submittedAt: true,
            changes: true,
            reviewLog: true,
            createdAt: true,
            updatedAt: true,
          },
        })
      ).docs
    : [];

  // Одна запись — один пакет: уже включённые в пакет не предлагаем.
  const taken = new Set(applications.flatMap((a) => changeIds(a.changes)));
  const free = mine.filter((e) => editableEntity(e) && !taken.has(e.id));

  const usedIds = [...new Set(applications.flatMap((a) => changeIds(a.changes)))];
  const entityById = new Map<number, any>(
    usedIds.length
      ? (
          await payload.find({
            collection: "entities",
            user,
            overrideAccess: true,
            draft: true,
            depth: 0,
            pagination: false,
            limit: 0,
            where: { id: { in: usedIds } },
            select: { name: true, type: true, world: true },
          })
        ).docs.map((e) => [Number(e.id), e])
      : [],
  );

  const worldName = new Map<number, string>(worlds.map((w) => [w.id, w.name]));
  const createHref = `${CABINET.materials}?new=${
    worlds.length === 1 ? worlds[0].id : "choose"
  }`;

  return (
    <main className={s.main}>
      <Crumbs
        items={[
          { label: "Мои материалы", href: CABINET.materials },
          { label: "Пакеты заявок" },
        ]}
      />
      <PageHead
        kicker="Мои материалы"
        title="Пакеты заявок"
        lead="Пакет объединяет несколько ваших заявок — черновиков и записей на доработке. Куратор раскрывает каждую заявку пакета, а решает весь пакет целиком: канонизирует все заявки или возвращает пакет на доработку с одним комментарием. Одна запись — один пакет."
        actions={
          worlds.length > 0 ? (
            <>
              <a className={c.btnGhost} href={CABINET.materials}>
                Мои материалы
              </a>
              <a className={c.btn} href={createHref}>
                ＋ Создать запись
              </a>
            </>
          ) : undefined
        }
      />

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

      <section className={s.panel}>
        <small>Новый пакет</small>
        <h2>Собрать пакет заявок</h2>
        {!worlds.length && (
          <p>
            У вас пока нет миров, где вы ведёте игры. Пакет собирается из
            черновиков и записей на доработке в ваших мирах.
          </p>
        )}
        {worlds.length > 0 && !free.length && (
          <>
            <p>
              Свободных заявок для пакета нет: черновики и записи на доработке
              уже разобраны по пакетам или отсутствуют. Создайте запись в «Моих
              материалах» — черновик появится здесь.
            </p>
            <a className={c.btn} href={createHref}>
              ＋ Создать запись
            </a>
          </>
        )}
        {worlds.length > 0 && free.length > 0 && (
          <form action={createApplication} className={s.fields}>
            <label className={s.field}>
              <span>Название пакета</span>
              <input type="text" name="title" required maxLength={200} />
            </label>
            <label className={s.field}>
              <span>Мир</span>
              <select name="world" required defaultValue={worldIds[0]}>
                {worlds.map((w) => (
                  <option key={w.id} value={w.id}>
                    {w.name}
                  </option>
                ))}
              </select>
            </label>
            <label className={s.field}>
              <span>Что меняется в пакете (необязательно)</span>
              <textarea name="note" rows={3} maxLength={2000} />
            </label>
            <div>
              <span className={s.hint}>
                Отметьте заявки: ваши черновики и записи на доработке
              </span>
              <div className={s.picks}>
                {worlds.map((w) => {
                  const rows = free.filter((e) => idOf(e.world) === w.id);
                  if (!rows.length) return null;
                  return (
                    <div key={w.id}>
                      <small className={s.hint}>{w.name}</small>
                      {rows.map((entity) => (
                        <label className={s.pick} key={entity.id}>
                          <input
                            type="checkbox"
                            name="changes"
                            value={entity.id}
                          />
                          <span>
                            <b aria-hidden="true">
                              {entityType(entity.type)?.glyph}
                            </b>{" "}
                            {entity.name}
                            <small>
                              {entityType(entity.type)?.singular ?? "Запись"}
                              {entity.needsChanges
                                ? " · на доработке"
                                : " · черновик"}
                            </small>
                          </span>
                        </label>
                      ))}
                    </div>
                  );
                })}
              </div>
            </div>
            <button>Собрать пакет</button>
          </form>
        )}
      </section>

      <section className={s.panel}>
        <small>Мои пакеты</small>
        <h2>
          {applications.length
            ? `Пакетов: ${applications.length}`
            : "Пакетов пока нет"}
        </h2>
        {!applications.length && (
          <p>
            Соберите пакет из нескольких заявок — Куратор увидит его в очереди
            одной карточкой и решит все заявки сразу.
          </p>
        )}
      </section>

      {applications.map((app) => {
        const state = applicationState(app as any);
        const ids = changeIds(app.changes);
        const editable = state === "draft" || state === "revision";
        return (
          <article
            key={app.id}
            id={`package-${app.id}`}
            className={s.panel}
          >
            <small>
              {worldName.get(idOf(app.world)) ?? "Мир архива"} ·{" "}
              {applicationStateLabels[state]}
            </small>
            <h2>{app.title}</h2>
            {app.note && <p>{app.note}</p>}

            <div className={s.chips}>
              {ids.map((id) => {
                const entity = entityById.get(id);
                return (
                  <a
                    key={id}
                    href={`/workspace/materials?id=${id}`}
                    title="Открыть запись в «Моих материалах»"
                  >
                    {entityType(entity?.type)?.glyph}{" "}
                    {entity?.name ?? `Запись №${id}`}
                  </a>
                );
              })}
            </div>

            {state === "waiting" && (
              <p>
                Пакет у Куратора: он раскрывает каждую заявку пакета и одним
                решением канонизирует все заявки или возвращает пакет на
                доработку.
              </p>
            )}
            {state === "revision" && (
              <p>
                Куратор вернул пакет на доработку: поправьте записи в «Моих
                материалах» и отправьте пакет снова.
              </p>
            )}
            {state === "canon" && (
              <p>Пакет канонизирован: все его заявки вошли в канон мира.</p>
            )}

            <History value={app.reviewLog} />

            <div className={s.acts}>
              {editable && (
                <form action={sendApplication}>
                  <input type="hidden" name="application" value={app.id} />
                  <button>
                    {state === "revision"
                      ? "Отправить пакет снова"
                      : "Отправить пакет на рассмотрение"}
                  </button>
                </form>
              )}
              {editable && (
                <form action={removeApplication}>
                  <input type="hidden" name="application" value={app.id} />
                  <button className={s.ghost}>Удалить пакет</button>
                </form>
              )}
              <small>
                Заявок: {ids.length} · создан{" "}
                {new Date(app.createdAt).toLocaleDateString("ru-RU", {
                  timeZone: "UTC",
                  day: "numeric",
                  month: "long",
                  year: "numeric",
                })}
              </small>
            </div>
          </article>
        );
      })}
    </main>
  );
}
