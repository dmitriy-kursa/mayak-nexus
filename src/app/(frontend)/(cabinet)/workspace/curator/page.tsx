import { notFound, redirect } from "next/navigation";
import type { Where } from "payload";
import { atLeast } from "@/access";
import { changeIds } from "@/lib/applications";
import { entityType, stageLabels } from "@/lib/entities";
import { decisionsHref, teamHref } from "@/lib/cabinet";
import { decide } from "../../review/actions";
import { session } from "../../../session";
import s from "../workspace.module.css";
import { Crumbs, PageHead } from "../../_ui/parts";

export const metadata = {
  title: "Сводка миров · Маяк Междумирья",
  robots: { index: false },
};
export const dynamic = "force-dynamic";

const messages = {
  canon: "Запись переведена в «Канон».",
  returned: "Заявка возвращена автору. Комментарий сохранён.",
  "bundle-canon": "Пакет заявок канонизирован целиком: все заявки пакета вошли в канон.",
  "bundle-returned": "Пакет заявок возвращён автору целиком. Комментарий сохранён.",
} as const;

const errors = {
  rights: "Для этого действия нужны права Куратора.",
  invalid: "Запрос не распознан. Обновите страницу и повторите.",
  denied: "Изменения не применены: запись вне ваших миров или уже недоступна.",
  bundle: "Запись входит в пакет заявок: решение принимается по пакету целиком.",
} as const;

/** Сколько заявок показываем в сводке мира до перехода в общую очередь. */
const SHOWN = 6;

export default async function CuratorWorkspace({
  searchParams,
}: {
  searchParams: Promise<{ done?: string; error?: string }>;
}) {
  const query = await searchParams;
  const { payload, user } = await session();
  if (!user) redirect("/login?next=/workspace/curator");
  if (!atLeast(user, "curator")) notFound();

  const admin = atLeast(user, "admin");
  const scope = admin
    ? {}
    : { where: { curators: { in: [user.id] } } as Where };

  const worlds = await payload.find({
    collection: "worlds",
    user,
    overrideAccess: false,
    draft: false,
    depth: 0,
    pagination: false,
    limit: 0,
    sort: "name",
    select: { name: true, slug: true, genre: true, system: true },
    ...scope,
  });
  const ids = worlds.docs.map((w) => w.id);

  // Читаем от имени пользователя: за пределами его миров ничего не придёт.
  const rows = ids.length
    ? (
        await payload.find({
          collection: "entities",
          user,
          overrideAccess: false,
          draft: false,
          depth: 0,
          pagination: false,
          limit: 0,
          sort: "-updatedAt",
          where: {
            and: [
              { _status: { equals: "published" } },
              { world: { in: ids } },
            ],
          },
          select: {
            name: true,
            type: true,
            stage: true,
            proposalFor: true,
            code: true,
            affectsWorlds: true,
            needsChanges: true,
            author: true,
            world: true,
            updatedAt: true,
          },
        })
      ).docs
    : [];

  const worldOf = (e: { world?: unknown }) =>
    typeof e.world === "object" && e.world
      ? (e.world as { id: number }).id
      : Number(e.world);

  // Очередь: отправленные заявки и одобренные, ждущие канонизации.
  // Возвращённые на доработку Куратору не показываем — он с ними ничего не делает.
  // Пакеты заявок: их заявки решаются только целиком, поэтому в одиночной
  // очереди они не показываются — только счётчик пакетов.
  const bundles = ids.length
    ? (
        await payload.find({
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
              { world: { in: ids } },
            ],
          },
          select: { title: true, world: true, changes: true },
        })
      ).docs
    : [];
  const bundledIds = new Set<number>(bundles.flatMap((b) => changeIds(b.changes)));
  const pending = rows.filter(
    (e) =>
      e.needsChanges !== true &&
      (e.stage === "draft" || e.stage === "approved") &&
      !bundledIds.has(e.id),
  );
  const canon = rows.filter(
    (e) => e.needsChanges !== true && e.stage === "canon" && !e.proposalFor,
  );

  const authorIds = [
    ...new Set(
      pending
        .map((e) =>
          typeof e.author === "object" && e.author
            ? e.author.id
            : Number(e.author),
        )
        .filter((id) => Number.isSafeInteger(id) && id > 0),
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

  const counts = (id: number) => {
    const queue = pending.filter((e) => worldOf(e) === id);
    return {
      queue,
      draft: queue.filter((e) => e.stage === "draft").length,
      approved: queue.filter((e) => e.stage === "approved").length,
      flagged: queue.filter((e) => e.affectsWorlds === true).length,
      canon: canon.filter((e) => worldOf(e) === id).length,
      bundles: bundles.filter((b) => worldOf(b) === id).length,
    };
  };
  const total = {
    draft: pending.filter((e) => e.stage === "draft").length,
    approved: pending.filter((e) => e.stage === "approved").length,
    flagged: pending.filter((e) => e.affectsWorlds === true).length,
    canon: canon.length,
  };

  return (
    <main className={s.main}>
      <Crumbs items={[{ label: "Сводка миров" }]} />
      <PageHead
        title="Сводка миров"
        lead={
          admin
            ? "Сводка по всем опубликованным мирам: что ждёт решения, что уже в каноне."
            : "Сводка по мирам, которые вы курируете: что ждёт решения, что уже в каноне."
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
            <small>Сводка</small>
            <h2>
              {pending.length
                ? `Ждут решения: ${pending.length}`
                : "Всё рассмотрено"}
            </h2>
            <div className={s.counters}>
              <a href={decisionsHref(null, "single")}>
                Ждут рассмотрения <b>{total.draft}</b>
              </a>
              <a href={decisionsHref(null, "single")}>
                Ждут канонизации <b>{total.approved}</b>
              </a>
              <span>
                В каноне <b>{total.canon}</b>
              </span>
              <span>
                Затрагивают другие миры <b>{total.flagged}</b>
              </span>
            </div>
          </section>

          {!worlds.docs.length && (
            <section className={s.panel}>
              <h2>Курируемых миров пока нет</h2>
              <p>
                Миры, в которых вас назначили Куратором, появятся здесь. Роли
                назначает Администратор или Хранитель.
              </p>
              <a href="/worlds">Выбрать мир →</a>
            </section>
          )}

          {worlds.docs.map((w) => {
            const c = counts(w.id);
            const slug = w.slug ?? "";
            const base = "/worlds/" + encodeURIComponent(slug);
            const queueHref = `/review?world=${encodeURIComponent(slug)}`;
            return (
              <article key={w.id} className={s.panel}>
                <small>{admin ? "Мир архива" : "Куратор мира"}</small>
                <h2>
                  <a href={base}>{w.name}</a>
                </h2>
                <p>{[w.genre, w.system].filter(Boolean).join(" · ")}</p>
                <div className={s.counters}>
                  <a href={decisionsHref(slug, "single")}>
                    Ждут рассмотрения <b>{c.draft}</b>
                  </a>
                  <a href={decisionsHref(slug, "single")}>
                    Ждут канонизации <b>{c.approved}</b>
                  </a>
                  <a href={`${base}?tab=encyclopedia`}>
                    В каноне <b>{c.canon}</b>
                  </a>
                  <span>
                    Затрагивают другие миры <b>{c.flagged}</b>
                  </span>
                  {c.bundles > 0 && (
                    <a href={decisionsHref(slug, "bundles")}>
                      Пакетов заявок <b>{c.bundles}</b>
                    </a>
                  )}
                </div>

                {c.queue.length > 0 && (
                  <>
                    <ul className={s.queue}>
                      {c.queue.slice(0, SHOWN).map((e) => {
                        const info = entityType(e.type);
                        const authorId =
                          typeof e.author === "object" && e.author
                            ? e.author.id
                            : Number(e.author);
                        const author = authorNames.get(authorId) ?? "";
                        return (
                          <li key={e.id}>
                            <div className={s.line}>
                              <span>
                                <b aria-hidden="true">{info?.glyph}</b>{" "}
                                <a href={`${queueHref}#entity-${e.id}`}>
                                  {e.name}
                                </a>
                              </span>
                              <small>
                                {info?.singular ?? "Запись"}
                                {e.code ? ` · ${e.code}` : ""}
                                {author ? ` · ${author}` : ""}
                              </small>
                              <span className={s.badge} data-stage={e.stage}>
                                {stageLabels[e.stage]}
                              </span>
                              {e.affectsWorlds && (
                                <span className={s.flag}>
                                  Затрагивает другие миры
                                </span>
                              )}
                            </div>
                            <div className={s.acts}>
                              <form action={decide}>
                                <input type="hidden" name="id" value={e.id} />
                                <input
                                  type="hidden"
                                  name="stamp"
                                  value={e.updatedAt}
                                />
                                <input
                                  type="hidden"
                                  name="back"
                                  value="/workspace/curator"
                                />
                                <button>Канонизировать</button>
                              </form>
                              <details>
                                <summary>Вернуть на доработку</summary>
                                <form action={decide}>
                                  <input type="hidden" name="id" value={e.id} />
                                  <input
                                    type="hidden"
                                    name="stamp"
                                    value={e.updatedAt}
                                  />
                                  <input
                                    type="hidden"
                                    name="back"
                                    value="/workspace/curator"
                                  />
                                  <input
                                    type="hidden"
                                    name="intent"
                                    value="return"
                                  />
                                  <label>
                                    Что нужно исправить?
                                    <textarea
                                      name="reason"
                                      rows={3}
                                      required
                                      maxLength={2000}
                                    />
                                  </label>
                                  <button className={s.ghost}>
                                    Отправить автору
                                  </button>
                                </form>
                              </details>
                            </div>
                          </li>
                        );
                      })}
                    </ul>
                    {c.queue.length > SHOWN && (
                      <p>
                        <a href={queueHref}>
                          Ещё в очереди: {c.queue.length - SHOWN} →
                        </a>
                      </p>
                    )}
                  </>
                )}

                <div className={s.links}>
                  <a href={queueHref}>Очередь заявок</a>
                  <a href={`${base}?tab=encyclopedia`}>Энциклопедия</a>
                  <a href={teamHref(slug)}>Команда мира</a>
                  <a href={`/workspace/materials?world=${w.id}`}>
                    Мои материалы
                  </a>
                </div>
              </article>
            );
          })}
    </main>
  );
}
