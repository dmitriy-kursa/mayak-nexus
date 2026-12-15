import { redirect } from "next/navigation";
import { session } from "../session";
import { Form } from "../Forms";
import { Avatar, PasswordForm } from "./Account";
import s from "../archive.module.css";

export const metadata = {
  title: "Мой кабинет · Маяк Междумирья",
  robots: { index: false },
};

const roleLabels = {
  initiate: 'Посвящённый',
  gm: 'Мастер',
  curator: 'Куратор',
  admin: 'Администратор',
  lorekeeper: 'Хранитель',
} as const;

const sections = [
  ["overview", "Обзор"],
  ["details", "Мой профиль"],
  ["security", "Безопасность"],
] as const;

export default async function Profile({
  searchParams,
}: {
  searchParams: Promise<{ tab?: string; saved?: string }>;
}) {
  const { user, payload } = await session();
  if (!user) redirect("/login?next=/profile");
  const { tab, saved } = await searchParams;
  const active =
    saved === "1"
      ? "details"
      : (sections.find(([key]) => key === tab)?.[0] ?? "overview");
  const { id, displayName, bio, role } = user;
  const { docs } =
    active === "overview"
      ? await payload.find({
          collection: "worlds",
          depth: 0,
          overrideAccess: false,
          user,
          pagination: false,
          sort: "name",
          select: { name: true, curators: true, closedAccess: true },
          where: {
            and: [
              { _status: { equals: "published" } },
              {
                or: [
                  { closedAccess: { in: [id] } },
                  { curators: { in: [id] } },
                ],
              },
            ],
          },
        })
      : { docs: [] };
  const initials =
    displayName
      .trim()
      .split(/\s+/)
      .slice(0, 2)
      .map((part) => Array.from(part)[0])
      .join("")
      .toUpperCase() || "М";
  const avatarEnabled = process.env.AVATAR_BUCKET === "avatars";

  return (
    <main className={`${s.inner} ${s.cabinet}`}>
      <p>
        <a href="/">Главная</a>　/　Личный кабинет
      </p>
      <header className={s.cabinetBanner}>
        <Avatar initials={initials} enabled={avatarEnabled} />
        <div>
          <small>Личный кабинет</small>
          <h1>{displayName}</h1>
          <span className={s.roleBadge} data-role={role}>
            {roleLabels[role] ?? 'Роль не определена'}
          </span>
          <p>
            В архиве с{" "}
            {new Date(user.createdAt).toLocaleDateString("ru-RU", {
              dateStyle: "long",
              timeZone: "UTC",
            })}
          </p>
        </div>
      </header>
      <nav className={s.cabinetNav} aria-label="Разделы кабинета">
        {sections.map(([key, title]) => (
          <a
            key={key}
            href={`/profile?tab=${key}`}
            aria-current={active === key ? "page" : undefined}
          >
            {title}
          </a>
        ))}
      </nav>
      {active === "overview" && (
        <div className={s.cabinetGrid}>
          <section>
            <h2>О себе</h2>
            <p className={s.biography}>
              {bio || "Вы ещё не добавили описание."}
            </p>
            <a href="/profile?tab=details">Редактировать профиль ↗</a>
          </section>
          <section>
            <h2>Права доступа</h2>
            <span className={s.roleBadge} data-role={role}>
              {roleLabels[role] ?? 'Роль не определена'}
            </span>
            {role === "lorekeeper" && (
              <p>Полномочия Хранителя действуют во всех мирах.</p>
            )}
            {role === "admin" && (
              <p>
                <a href="/admin">Открыть панель управления ↗</a>
              </p>
            )}
            <h3>Персональные назначения</h3>
            {docs.length ? (
              docs.map((world) => {
                const belongs = (entry: number | { id: number }) =>
                  (typeof entry === "number" ? entry : entry.id) === id;
                return (
                  <div className={s.permit} key={world.id}>
                    <strong>{world.name}</strong>
                    <small>
                      {[
                        world.curators?.some(belongs) && "Куратор",
                        world.closedAccess?.some(belongs) && "Закрытый слой",
                      ]
                        .filter(Boolean)
                        .join(" · ")}
                    </small>
                  </div>
                );
              })
            ) : (
              <p>Персональных назначений пока нет.</p>
            )}
            <a href="/#worlds">Миры архива ↗</a>
          </section>
        </div>
      )}
      {active === "details" && (
        <div className={s.cabinetGrid}>
          <section>
            <h2>Личные данные</h2>
            <p>{user.email}</p>
            {saved === "1" && <p role="status">Изменения сохранены.</p>}
            <Form profile={{ id, displayName, bio, role }} />
          </section>
          <section>
            <h2>Аватар</h2>
            <Avatar initials={initials} enabled={avatarEnabled} editable />
          </section>
        </div>
      )}
      {active === "security" && (
        <section className={s.securityPanel}>
          <h2>Изменение пароля</h2>
          <PasswordForm />
        </section>
      )}
    </main>
  );
}
