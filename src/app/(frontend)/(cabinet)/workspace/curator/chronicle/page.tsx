import { notFound, redirect } from "next/navigation";
import type { Where } from "payload";
import { atLeast } from "@/access";
import { CABINET } from "@/lib/cabinet";
import { chronicleHint, formatGameDate, orderChronicle } from "@/lib/chronicle";
import { session } from "../../../../session";
import { Crumbs, PageHead } from "../../../_ui/parts";
import { saveChronicleEntry } from "./actions";
import c from "./chronicle.module.css";

export const metadata = {
  title: "Летопись · Управление миром · Маяк Междумирья",
  robots: { index: false },
};
export const dynamic = "force-dynamic";

const messages = {
  saved: "Событие летописи сохранено.",
} as const;

const errors = {
  rights: "Для этого действия нужны права Куратора мира.",
  invalid:
    "Проверьте поля: порядок — число в разумных пределах, эпоха и дата — до 160 знаков.",
  denied:
    "Изменения не применены: событие вне ваших миров, ещё не в каноне или уже изменено.",
} as const;

const worldIdOf = (value: unknown) =>
  typeof value === "object" && value
    ? Number((value as { id?: unknown }).id)
    : Number(value);

export default async function CuratorChronicle({
  searchParams,
}: {
  searchParams: Promise<{ done?: string; error?: string }>;
}) {
  const query = await searchParams;
  const { payload, user } = await session();
  if (!user) redirect("/login?next=/workspace/curator/chronicle");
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
    select: { name: true, slug: true },
    ...scope,
  });
  const ids = worlds.docs.map((world) => world.id);

  // Летопись мира — только канонические события. Заявки, ещё не ставшие
  // каноном, в хронологию не попадают: их даты правятся после канонизации.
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
          sort: "name",
          where: {
            and: [
              { _status: { equals: "published" } },
              { stage: { equals: "canon" } },
              { proposalFor: { equals: null } },
              { type: { equals: "event" } },
              { world: { in: ids } },
            ],
          },
          select: {
            name: true,
            slug: true,
            era: true,
            inWorldDate: true,
            inWorldOrder: true,
            inChronicle: true,
            gameDate: true,
            world: true,
            updatedAt: true,
          },
        })
      ).docs
    : [];

  return (
    <main className={c.main}>
      <Crumbs />
      <PageHead
        title="Летопись миров"
        lead="Хронология каждого мира строится по его собственному календарю. Отметьте значимые последствия игр и задайте им внутримировую дату — они встанут в летопись по порядку."
      />

      {typeof query.done === "string" &&
        messages[query.done as keyof typeof messages] && (
          <p role="status">{messages[query.done as keyof typeof messages]}</p>
        )}
      {typeof query.error === "string" &&
        errors[query.error as keyof typeof errors] && (
          <p role="alert">{errors[query.error as keyof typeof errors]}</p>
        )}

      <details className={c.howto}>
        <summary>Как устроена летопись</summary>
        <p className={c.lead}>{chronicleHint}</p>
        <p className={c.note}>
          Событие без числа идёт в конец летописи; при равных датах порядок решает
          дата игры. Эпоха показывается подписью к дате.
        </p>
      </details>

      {!worlds.docs.length && (
        <section className={c.panel}>
          <h2>Курируемых миров пока нет</h2>
          <p className={c.lead}>
            У вас пока нет миров, где вы Куратор. Летопись правят Куратор мира,
            Администратор и Хранитель.
          </p>
          <p className={c.act}>
            <a href={CABINET.worlds}>Мои миры</a>
          </p>
        </section>
      )}

      {worlds.docs.map((world) => {
        const list = rows.filter((row) => worldIdOf(row.world) === world.id);
        const listed = orderChronicle(
          list.filter((row) => row.inChronicle === true),
        );
        const rest = list.filter((row) => row.inChronicle !== true);
        const base = `/worlds/${encodeURIComponent(world.slug)}`;

        return (
          <section className={c.panel} key={world.id} id={`world-${world.id}`}>
            <small>Летопись мира</small>
            <h2>{world.name}</h2>
            <p className={c.counters}>
              <span>
                В летописи: <b>{listed.length}</b>
              </span>
              <span>
                Вне летописи: <b>{rest.length}</b>
              </span>
              <a href={`${base}?tab=chronicle`}>Открыть летопись ↗</a>
            </p>

            {!list.length && (
              <div className={c.empty}>
                <p className={c.note}>
                  В этом мире пока нет событий в каноне. Летопись собирается из
                  записей типа «Событие», прошедших канонизацию.
                </p>
                <a href={`/review?world=${encodeURIComponent(world.slug)}`}>
                  Очередь заявок мира
                </a>
              </div>
            )}

            {[...listed, ...rest].map((row) => (
              <article className={c.row} key={row.id}>
                <div className={c.rowHead}>
                  {row.slug ? (
                    <a href={`${base}/${encodeURIComponent(row.slug)}`}>
                      {row.name}
                    </a>
                  ) : (
                    <span>{row.name}</span>
                  )}
                  <small>
                    {row.inWorldDate || "внутримировая дата не указана"} · игра:{" "}
                    {formatGameDate(row.gameDate) ?? "—"}
                  </small>
                  {row.inChronicle === true && <em>в летописи</em>}
                </div>

                <form action={saveChronicleEntry} className={c.form}>
                  <input type="hidden" name="id" value={row.id} />
                  <input type="hidden" name="stamp" value={row.updatedAt} />

                  <label>
                    Внутримировая дата
                    <input
                      type="text"
                      name="inWorldDate"
                      maxLength={160}
                      defaultValue={row.inWorldDate ?? ""}
                    />
                  </label>

                  <label>
                    Эпоха
                    <input
                      type="text"
                      name="era"
                      maxLength={80}
                      defaultValue={row.era ?? ""}
                    />
                  </label>

                  <label>
                    Порядок (число)
                    <input
                      type="number"
                      name="order"
                      step="any"
                      defaultValue={row.inWorldOrder ?? ""}
                    />
                  </label>

                  <label className={c.check}>
                    <input
                      type="checkbox"
                      name="inChronicle"
                      defaultChecked={row.inChronicle === true}
                    />
                    Событие летописи
                  </label>

                  <button className={c.save}>Сохранить</button>
                </form>
              </article>
            ))}
          </section>
        );
      })}
    </main>
  );
}
