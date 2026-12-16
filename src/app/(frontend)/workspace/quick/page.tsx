import { notFound, redirect } from "next/navigation";
import { atLeast } from "@/access";
import { session } from "../../session";
import { worldsFor } from "../materials/model";
import { QuickForm } from "./QuickForm";
import s from "../materials/desk.module.css";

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

  return (
    <main className={s.main}>
      <div>
        <a href="/workspace">Мои миры</a>　/　
        <a href="/workspace/materials">Мои материалы</a>　/　Быстрая заявка
      </div>
      <div className={s.banner}>
        <div>
          <small>Рабочее пространство</small>
          <h1>Быстрая заявка</h1>
        </div>
      </div>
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
