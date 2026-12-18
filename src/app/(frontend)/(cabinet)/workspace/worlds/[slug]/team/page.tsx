import { notFound, redirect } from "next/navigation";
import { atLeast } from "@/access";
import { CABINET, teamHref } from "@/lib/cabinet";
import { session } from "../../../../../session";
import { duty, includesUser } from "../../../team";
import { saveTeam } from "../../../actions";
import { Crumbs, PageHead } from "../../../../_ui/parts";
import s from "../../../workspace.module.css";

export const metadata = {
  title: "Команда мира · Маяк Междумирья",
  robots: { index: false },
};
export const dynamic = "force-dynamic";

export default async function TeamPage({
  params,
  searchParams,
}: {
  params: Promise<{ slug: string }>;
  searchParams: Promise<{ result?: string }>;
}) {
  const { slug } = await params;
  const { result } = await searchParams;
  const { payload, user } = await session();
  if (!user) redirect("/login?next=/workspace");
  if (!atLeast(user, "curator")) notFound();

  const admin = atLeast(user, "admin");
  let decoded = slug;
  try {
    decoded = decodeURIComponent(slug);
  } catch {}

  const { docs } = await payload.find({
    collection: "worlds",
    depth: 0,
    overrideAccess: true,
    draft: false,
    pagination: false,
    limit: 1,
    where: {
      and: [{ _status: { equals: "published" } }, { slug: { equals: decoded } }],
    },
    select: { name: true, slug: true, curators: true, masters: true, updatedAt: true },
  });
  const world = docs[0];
  const role = world ? duty(user, world) : null;
  if (!world || !(admin || role === "Куратор")) notFound();

  const people = (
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
  ).docs;

  const name = world.name ?? "Мир";

  return (
    <main className={s.main}>
      <Crumbs
        items={[
          { label: "Мои миры", href: CABINET.worlds },
          { label: name, href: `/worlds/${encodeURIComponent(decoded)}` },
          { label: "Команда мира" },
        ]}
      />
      <PageHead
        title="Команда мира"
        lead={`Отметьте Мастеров мира «${name}». Кураторы мира уже имеют доступ к Мастерской.`}
      />
      <section className={s.panel}>
        {typeof result === "string" && result === "saved" && (
          <p role="status">Состав команды сохранён.</p>
        )}
        {typeof result === "string" && result === "failed" && (
          <p role="alert">
            Изменения не сохранены. Проверьте, нет ли черновика или блокировки
            мира в Payload, затем обновите страницу.
          </p>
        )}
        <form action={saveTeam}>
          <input type="hidden" name="world" value={world.id} />
          <input type="hidden" name="stamp" value={world.updatedAt} />
          {people.map((person) => {
            const lead =
              person.role === "curator" &&
              includesUser(world.curators, person.id);
            return (
              <label key={person.id}>
                <input
                  type="checkbox"
                  name="member"
                  disabled={lead}
                  value={person.id}
                  defaultChecked={
                    lead || includesUser(world.masters, person.id)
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
          <a href={CABINET.worlds}>← К моим мирам</a>
        </form>
      </section>
    </main>
  );
}
