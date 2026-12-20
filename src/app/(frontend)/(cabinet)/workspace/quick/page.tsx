import { notFound, redirect } from "next/navigation";
import { atLeast } from "@/access";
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
  const picked = worlds.find((w) => String(w.id) === q.world) ?? worlds[0];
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
          />
        </>
      ) : (
        <section className={s.card}>
          <h2>Пока некуда подать заявку</h2>
          <p>
            Нужно назначение в опубликованном мире. Обратитесь к Куратору мира
            или к Администратору.
          </p>
        </section>
      )}
    </main>
  );
}
