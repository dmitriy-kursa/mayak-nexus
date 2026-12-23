import { notFound, redirect } from "next/navigation";
import { atLeast } from "@/access";
import { CABINET } from "@/lib/cabinet";
import { session } from "../../../session";
import { worldsFor } from "../materials/model";
import { QuickForm } from "./QuickForm";
import s from "../materials/desk.module.css";
import { Crumbs, PageHead } from "../../_ui/parts";

export const dynamic = "force-dynamic";
export const metadata = {
  title: "Быстрая заявка · Маяк Междумирья",
  robots: { index: false },
};

/** Сегодняшняя дата по Москве — сервер может жить в другом часовом поясе. */
const todayInMoscow = () =>
  new Intl.DateTimeFormat("en-CA", {
    timeZone: "Europe/Moscow",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date());

export default async function Quick({
  searchParams,
}: {
  searchParams: Promise<{ world?: string }>;
}) {
  const { payload, user } = await session();
  if (!user) redirect("/login?next=/workspace/quick");
  if (!atLeast(user, "gm")) notFound();

  const q = await searchParams;
  const worlds = await worldsFor(payload, user);
  // Явно выбранный мир не подменяем первым доступным (QA U1).
  const asked = typeof q.world === "string" ? q.world : "";
  const picked = asked
    ? worlds.find((w) => String(w.id) === asked)
    : worlds[0];
  // Опубликованные миры для выбора затронутых (v0.6.0).
  const affected = (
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
  ).docs.map((w) => ({ id: w.id, name: w.name }));

  // GAME-01 (v0.6.6): «Изменить существующее» — свои черновики и записи на доработке
  // в доступных мирах. Записи других авторов и миров сюда не попадают.
  const worldIds = worlds.map((w) => w.id);
  const existingRows = worldIds.length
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
              {
                or: [
                  { _status: { equals: "draft" } },
                  { needsChanges: { equals: true } },
                ],
              },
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
  const existing = existingRows.map((row) => ({
    id: row.id,
    name: row.name,
    type: row.type ?? "",
    world:
      typeof row.world === "object" && row.world
        ? row.world.id
        : Number(row.world),
    revision: row.needsChanges === true,
  }));

  return (
    <main className={s.main}>
      <Crumbs items={[{ label: "Быстрая заявка" }]} />
      <PageHead title="Быстрая заявка" />
      {picked ? (
        <>
          <p>
            Заполните за пару минут, пока свежи воспоминания о партии. Полноценные
            статьи можно оформить позже: заявка уже станет черновиком или уйдёт
            Куратору мира.
          </p>
          <QuickForm
            worlds={worlds.map((w) => ({
              id: w.id,
              name: w.name,
              job: w.job,
            }))}
            initialWorld={picked.id}
            owner={user.role === "lorekeeper"}
            today={todayInMoscow()}
            affected={affected}
            canMultiverse={atLeast(user, "admin")}
            existing={existing}
          />
        </>
      ) : asked && worlds.length > 0 ? (
        <section className={s.card}>
          <h2>Мир недоступен</h2>
          <p>
            Мир, на который вы перешли, больше не входит в ваши назначения.
            Выберите доступный мир — форма откроется с ним.
          </p>
          <p>
            {worlds.map((w, index) => (
              <span key={w.id}>
                {index > 0 && " · "}
                <a href={`${CABINET.quick}?world=${w.id}`}>{w.name}</a>
              </span>
            ))}
          </p>
          <p>
            <a href={CABINET.worlds}>← Мои миры</a>
          </p>
        </section>
      ) : (
        <section className={s.card}>
          <h2>Пока некуда подать заявку</h2>
          <p>
            Нужно назначение в опубликованном мире. Обратитесь к Куратору мира
            или к Администратору.
          </p>
          <p>
            <a href={CABINET.catalog}>Каталог миров</a>
          </p>
        </section>
      )}
    </main>
  );
}
