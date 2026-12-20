import { redirect } from "next/navigation";
import { session } from "../../../session";
import { atLeast } from "@/access";
import { CABINET, teamHref } from "@/lib/cabinet";
import { duty, includesUser } from "../team";
import { Chips, Crumbs, PageHead } from "../../_ui/parts";
import c from "../../cabinet.module.css";
import s from "../workspace.module.css";

export const metadata = {
  title: "Мои миры · Маяк Междумирья",
  robots: { index: false },
};

export default async function Worlds({
  searchParams,
}: {
  searchParams: Promise<{ team?: string; scope?: string }>;
}) {
  const { payload, user } = await session();
  if (!user) redirect("/login?next=/workspace/worlds");
  const { team, scope } = await searchParams;
  const admin = atLeast(user, "admin");
  const gm = atLeast(user, "gm");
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
  const all = docs
    .map((w) => ({ ...w, job: duty(user, w) }))
    .filter((w) => w.job || includesUser(w.closedAccess, user.id));
  // Старые ссылки /workspace?team=ID ведут на отдельную страницу команды мира.
  if (typeof team === "string") {
    const asked = all.find(
      (w) => String(w.id) === team && (admin || w.job === "Куратор"),
    );
    if (asked?.slug) redirect(teamHref(asked.slug));
  }
  const personal = (w: (typeof all)[number]) =>
    includesUser(w.curators, user.id) ||
    includesUser(w.masters, user.id) ||
    includesUser(w.closedAccess, user.id);
  const own = all.filter(personal);
  const mineOnly = admin && scope === "mine";
  const worlds = mineOnly ? own : all;
  // Свои материалы: нужны только для счётчиков на карточках миров.
  const mine = gm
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
  const jobWorlds = gm ? all.filter((w) => w.job) : [];
  const canCreate = jobWorlds.length > 0;
  return (
    <main className={s.main}>
      <Crumbs items={[{ label: "Мои миры" }]} />
      <PageHead
        title="Мои миры"
        lead={
          admin
            ? mineOnly
              ? "Миры, где у вас есть назначение или допуск."
              : "Все опубликованные миры и их команды."
            : "Здесь собраны миры, в которых вы ведёте игры или получили допуск."
        }
        actions={
          canCreate ? (
            <>
              <a
                className={c.btnGhost}
                href={`${CABINET.quick}${
                  jobWorlds.length === 1 ? `?world=${jobWorlds[0].id}` : ""
                }`}
              >
                ⚡ Быстрая заявка
              </a>
              <a
                className={c.btn}
                href={`${CABINET.materials}?new=${
                  jobWorlds.length === 1 ? jobWorlds[0].id : "choose"
                }`}
              >
                ＋ Новая запись
              </a>
            </>
          ) : undefined
        }
      />
      {admin && all.length > 0 && (
        <Chips
          label="Какие миры показывать"
          items={[
            {
              href: "/workspace",
              label: "Все миры",
              count: all.length,
              current: !mineOnly,
            },
            {
              href: "/workspace?scope=mine",
              label: "Только мои",
              count: own.length,
              current: mineOnly,
            },
          ]}
        />
      )}
      {!worlds.length && (
        <section className={s.panel}>
          <h2>
            {mineOnly
              ? "Своих назначений пока нет"
              : "Здесь появятся ваши миры"}
          </h2>
          <p>
            {gm
              ? "Чтобы вести игру, обратитесь к Куратору мира. Открытые статьи можно читать в каталоге."
              : "Миры, где вам выдали допуск, появятся здесь. Открытые статьи можно читать в каталоге, а выданные материалы — в разделе «Открытия»."}
          </p>
          <div className={s.links}>
            <a href={CABINET.received}>Открытия</a>
            <a href={CABINET.catalog}>Каталог миров</a>
          </div>
        </section>
      )}
      {worlds.map((w) => {
        const base = "/worlds/" + encodeURIComponent(w.slug);
        const counts = tally(w.id);
        const lead = admin || w.job === "Куратор";
        return (
          <article key={w.id} className={s.panel}>
            <small>{w.job ?? "Игрок · закрытый слой"}</small>
            <h2>
              <a href={base}>{w.name}</a>
            </h2>
            <p>{[w.genre, w.system].filter(Boolean).join(" · ")}</p>
            <div className={s.links}>
              {w.job && (
                <a href={`${CABINET.materials}?new=${w.id}`}>
                  ＋ Новая запись
                </a>
              )}
              {w.job && (
                <a href={`${CABINET.quick}?world=${w.id}`}>
                  ⚡ Быстрая заявка
                </a>
              )}
              {w.job && counts.drafts > 0 && (
                <a
                  href={`${CABINET.materials}?tab=draft&world=${w.id}`}
                >
                  Черновики: {counts.drafts}
                </a>
              )}
              {w.job && counts.revisions > 0 && (
                <a
                  href={`${CABINET.materials}?tab=revision&world=${w.id}`}
                >
                  На доработке: {counts.revisions}
                </a>
              )}
              {lead && w.slug && (
                <a href={teamHref(w.slug)}>Команда мира</a>
              )}
              <a href={base + "?tab=encyclopedia"}>Энциклопедия</a>
              {lead && (
                <a href={`/review?world=${encodeURIComponent(w.slug)}`}>
                  Заявки мира
                </a>
              )}
            </div>
          </article>
        );
      })}
    </main>
  );
}
