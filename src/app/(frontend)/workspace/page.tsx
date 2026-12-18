import { redirect } from "next/navigation";
import { session } from "../session";
import { atLeast } from "@/access";
import { duty, includesUser } from "./team";
import { saveTeam } from "./actions";
import s from "./workspace.module.css";
export const metadata = {
  title: "Мои миры · Маяк Междумирья",
  robots: { index: false },
};
export default async function Workspace({
  searchParams,
}: {
  searchParams: Promise<{ team?: string; result?: string }>;
}) {
  const { payload, user } = await session();
  if (!user) redirect("/login?next=/workspace");
  const { team, result } = await searchParams;
  const admin = atLeast(user, "admin");
  const openedCount = (
    await payload.find({
      collection: "grants",
      user,
      overrideAccess: false,
      depth: 0,
      limit: 1,
      where: {
        and: [{ user: { equals: user.id } }, { revoked: { not_equals: true } }],
      },
      select: { revoked: true },
    })
  ).totalDocs;
  // Read only assignment IDs on the server. Never return the roster to a player.
  const { docs } = await payload.find({
    collection: "worlds",
    depth: 0,
    overrideAccess: true,
    draft: false,
    pagination: false,
    limit: 0,
    sort: "name",
    where: { _status: { equals: "published" } },
    select: {
      name: true,
      slug: true,
      genre: true,
      system: true,
      curators: true,
      masters: true,
      closedAccess: true,
      updatedAt: true,
    },
  });
  const worlds = docs
    .map((w) => ({ ...w, job: duty(user, w) }))
    .filter((w) => w.job || includesUser(w.closedAccess, user.id));
  const active = worlds.find(
    (w) => String(w.id) === team && (admin || w.job === "Куратор"),
  );
  const people = active
    ? (
        await payload.find({
          collection: "users",
          overrideAccess: true,
          depth: 0,
          pagination: false,
          limit: 0,
          sort: "displayName",
          where: { role: { in: ["gm", "curator"] } },
          select: { displayName: true, role: true },
        })
      ).docs
    : [];
  // Свои материалы: нужны только для счётчиков на карточках миров.
  const mine = atLeast(user, "gm")
    ? (
        await payload.find({
          collection: "entities",
          user,
          overrideAccess: false,
          draft: true,
          depth: 0,
          pagination: false,
          limit: 0,
          where: { author: { equals: user.id } },
          select: {
            world: true,
            stage: true,
            _status: true,
            needsChanges: true,
          },
        })
      ).docs
    : [];
  const tally = (worldId: number) => {
    let drafts = 0;
    let revisions = 0;
    for (const e of mine) {
      const id =
        typeof e.world === "object" && e.world ? e.world.id : Number(e.world);
      if (id !== worldId) continue;
      if (e.needsChanges) revisions += 1;
      else if (e._status === "draft") drafts += 1;
    }
    return { drafts, revisions };
  };
  return (
    <main className={s.main}>
      <div className={s.crumb}>
        <a href="/profile">Мой кабинет</a>　/　Рабочее пространство
      </div>
      <header className={s.hero}>
        <small>Архив Междумирья</small>
        <h1>Мои миры</h1>
        <p>
          {admin
            ? "Все опубликованные миры и их команды."
            : "Здесь собраны миры, в которых вы ведёте игры или получили допуск."}
        </p>
      </header>
      <div className={s.grid}>
        <aside>
          <small>Разделы</small>
          <a href="/workspace" aria-current="page">
            Мои миры <span>{worlds.length}</span>
          </a>
          <a href="/workspace/openings/received">
            Мои открытия {openedCount > 0 && <span>{openedCount}</span>}
          </a>
          {atLeast(user, "gm") && <a href="/workspace/openings">Открытия</a>}
          {atLeast(user, "gm") && (
            <a href="/workspace/materials">
              Мои материалы
              {mine.length > 0 && <span>{mine.length}</span>}
            </a>
          )}
          {atLeast(user, "gm") && (
            <a href="/workspace/quick">⚡ Быстрая заявка</a>
          )}
          {atLeast(user, "curator") && (
            <a href="/workspace/curator">Управление миром</a>
          )}
          {atLeast(user, "curator") && <a href="/review">Очередь заявок ↗</a>}
          <a href="/worlds">Каталог миров ↗</a>
          {admin && <a href="/admin">Управление ↗</a>}
        </aside>
        <div>
          {active && (
            <section className={s.panel} id="team">
              <small>Команда мира</small>
              <h2>{active.name}</h2>
              <p>
                Отметьте ведущих этого мира. Кураторы мира уже имеют доступ к
                Мастерской.
              </p>
              {result === "saved" && (
                <p role="status">Состав команды сохранён.</p>
              )}
              {result === "failed" && (
                <p role="alert">
                  Изменения не сохранены. Проверьте, нет ли черновика или
                  блокировки мира в Payload, затем обновите страницу.
                </p>
              )}
              <form action={saveTeam}>
                <input type="hidden" name="world" value={active.id} />
                <input type="hidden" name="stamp" value={active.updatedAt} />
                {people.map((person) => {
                  const lead =
                    person.role === "curator" &&
                    includesUser(active.curators, person.id);
                  return (
                    <label key={person.id}>
                      <input
                        type="checkbox"
                        name="member"
                        disabled={lead}
                        value={person.id}
                        defaultChecked={
                          lead || includesUser(active.masters, person.id)
                        }
                      />
                      {person.displayName}{" "}
                      <span>{lead ? "Куратор мира" : "№ " + person.id}</span>
                    </label>
                  );
                })}
                {people.length ? (
                  <button>Сохранить команду</button>
                ) : (
                  <p>Пока нет Мастеров. Роли назначаются в Payload.</p>
                )}{" "}
                <a href="/workspace">Закрыть</a>
              </form>
            </section>
          )}
          {!worlds.length && (
            <section className={s.panel}>
              <h2>Здесь появятся ваши миры</h2>
              <p>
                Чтобы вести игру, обратитесь к Куратору мира. Открытые статьи
                можно читать в каталоге.
              </p>
              <a href="/worlds">Выбрать мир →</a>
            </section>
          )}
          {worlds
            .filter((w) => w.id !== active?.id)
            .map((w) => {
              const base = "/worlds/" + encodeURIComponent(w.slug);
              const counts = tally(w.id);
              return (
                <article key={w.id} className={s.panel}>
                  <small>{w.job ?? "Игрок · закрытый слой"}</small>
                  <h2>
                    <a href={base}>{w.name}</a>
                  </h2>
                  <p>{[w.genre, w.system].filter(Boolean).join(" · ")}</p>
                  <div className={s.links}>
                    {w.job && (
                      <a href={`/workspace/quick?world=${w.id}`}>
                        ⚡ Быстрая заявка
                      </a>
                    )}
                    {w.job && (
                      <a href={`/workspace/materials?new=${w.id}`}>
                        ＋ Создать запись
                      </a>
                    )}
                    {w.job && counts.drafts > 0 && (
                      <a href={`/workspace/materials?tab=draft&world=${w.id}`}>
                        Черновики: {counts.drafts}
                      </a>
                    )}
                    {w.job && counts.revisions > 0 && (
                      <a
                        href={`/workspace/materials?tab=revision&world=${w.id}`}
                      >
                        На доработке: {counts.revisions}
                      </a>
                    )}
                    <a href={base + "?tab=encyclopedia"}>Энциклопедия ↗</a>
                    {(admin || w.job === "Куратор") && (
                      <>
                        <a href={"/workspace?team=" + w.id + "#team"}>
                          Команда мира
                        </a>
                        <a href={"/review?world=" + encodeURIComponent(w.slug)}>
                          Заявки
                        </a>
                      </>
                    )}
                  </div>
                </article>
              );
            })}
        </div>
      </div>
    </main>
  );
}
