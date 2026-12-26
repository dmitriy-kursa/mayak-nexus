import { notFound, redirect } from "next/navigation";
import { session } from "../../../session";
import { CABINET, reviewHref, teamHref } from "@/lib/cabinet";
import { Crumbs, PageHead } from "../../_ui/parts";
import { changeIds } from "@/lib/applications";
import type { Where } from "payload";
import c from "../../cabinet.module.css";
import s from "./manage.module.css";
export const dynamic = "force-dynamic";
export const metadata = {
  title: "Управление архивом · Маяк Междумирья",
  robots: { index: false },
};
const roles = {
  initiate: "Посвящённый",
  gm: "Мастер",
  curator: "Куратор",
  admin: "Администратор",
  lorekeeper: "Хранитель",
};
const cms = "/admin/collections/";
const base = CABINET.manage;
export default async function Manage({
  searchParams,
}: {
  searchParams: Promise<{
    tab?: string;
    q?: string;
    page?: string;
    role?: string;
  }>;
}) {
  const { user, payload } = await session();
  if (!user) redirect("/login?next=/workspace/manage");
  const keeper = user.role === "lorekeeper";
  if (!keeper && user.role !== "admin") notFound();
  const params = await searchParams;
  const tabs = [
    ["worlds", "Миры"],
    ["users", "Пользователи"],
    ["crossworld", "Межмировые заявки"],
  ];
  if (keeper) tabs.push(["multiverse", "Мультивселенная"]);
  const tab = params.tab ?? "worlds";
  if (!tabs.some(([id]) => id === tab)) notFound();
  const q = typeof params.q === "string" ? params.q.trim().slice(0, 100) : "";
  const role =
    tab === "users" &&
    typeof params.role === "string" &&
    Object.hasOwn(roles, params.role)
      ? params.role
      : "";
  const page =
    typeof params.page === "string" && /^[1-9]\d{0,4}$/.test(params.page)
      ? Number(params.page)
      : 1;
  const opts = {
    user,
    overrideAccess: false,
    depth: 0,
    limit: 12,
    page,
  } as const;
  const filters: Where[] = [];
  if (q)
    filters.push({
      [tab === "users" ? "displayName" : "name"]: { contains: q },
    });
  if (role) filters.push({ role: { equals: role } });
  const where: Where = filters.length ? { and: filters } : {};
  const link = (n: number) =>
    `${base}?${new URLSearchParams({ tab, q, role, page: String(n) })}#results`;
  type Row = { id: number; title: string; note: string; links: string[][] };
  let rows: Row[] = [];
  let total = 0;
  let pages = 1;
  if (tab === "worlds") {
    const result = await payload.find({
      ...opts,
      collection: "worlds",
      draft: true,
      where,
      sort: ["name", "id"],
      select: {
        name: true,
        slug: true,
        _status: true,
        system: true,
        curators: true,
      },
    });
    total = result.totalDocs;
    pages = result.totalPages;
    rows = result.docs.map((w) => ({
      id: w.id,
      title: w.name || `Мир №${w.id}`,
      note: [
        w._status === "published" ? "Опубликован" : "Черновик",
        w.system,
        w.curators?.length ? `Кураторов: ${w.curators.length}` : "Нет куратора",
      ]
        .filter(Boolean)
        .join(" · "),
      links: [
        ...(w._status === "published" && w.slug
          ? [
              [teamHref(w.slug), "Команда"],
              [reviewHref({ world: w.slug }), "Очередь"],
            ]
          : []),
        [cms + "worlds/" + w.id, "Редактировать ↗"],
      ],
    }));
  } else if (tab === "users") {
    const result = await payload.find({
      ...opts,
      collection: "users",
      where,
      sort: ["displayName", "id"],
      select: { displayName: true, role: true },
    });
    total = result.totalDocs;
    pages = result.totalPages;
    rows = result.docs.map((u) => ({
      id: u.id,
      title: u.displayName || `Пользователь №${u.id}`,
      note: `${roles[u.role ?? "initiate"]} · №${u.id}${u.id === user.id ? " · Вы" : ""}`,
      links: [
        [
          cms + "users/" + u.id,
          keeper || !["admin", "lorekeeper"].includes(u.role ?? "")
            ? "Профиль и роль ↗"
            : "Профиль ↗",
        ],
      ],
    }));
  } else {
    const result = await payload.find({
      ...opts,
      collection: "entities",
      draft: false,
      sort: ["createdAt", "id"],
      where: {
        and: [
          ...filters,
          { scope: { equals: tab } },
          { _status: { equals: "published" } },
          { needsChanges: { equals: false } },
          { stage: { in: ["draft", "approved"] } },
        ],
      },
      select: { name: true, stage: true, createdAt: true },
    });
    total = result.totalDocs;
    pages = result.totalPages;
    const ids = result.docs.map((e) => e.id);
    const groups = ids.length
      ? (
          await payload.find({
            user,
            overrideAccess: false,
            depth: 0,
            collection: "applications",
            pagination: false,
            limit: 0,
            where: {
              and: [
                { changes: { in: ids } },
                { submittedAt: { not_equals: null } },
                { needsChanges: { not_equals: true } },
                { stage: { in: ["draft", "approved"] } },
              ],
            },
            select: { changes: true },
          })
        ).docs
      : [];
    rows = result.docs.map((e) => {
      const group = groups.find((g) => {
        const items = changeIds(g.changes);
        return items.length > 1 && items.includes(e.id);
      });
      return {
        id: e.id,
        title: e.name,
        note: [
          e.stage === "approved" ? "Ждёт утверждения" : "На рассмотрении",
          new Date(e.createdAt).toLocaleDateString("ru-RU", {
            timeZone: "UTC",
          }),
        ].join(" · "),
        links: [
          [
            reviewHref(group ? { application: group.id } : { entity: e.id }),
            group ? "Открыть пакет" : "Рассмотреть",
          ],
        ],
      };
    });
  }
  return (
    <main className={s.main}>
      <Crumbs />
      <PageHead
        kicker={keeper ? "Хранитель" : "Администратор"}
        title="Управление архивом"
        lead="Управляйте мирами и участниками. Решения по заявкам принимаются в очереди."
        actions={
          <a className={c.btn} href={cms + "worlds/create"}>
            ＋ Создать мир ↗
          </a>
        }
      />
      <nav aria-label="Разделы управления" className={s.tabs}>
        {tabs.map(([key, label]) => (
          <a
            key={key}
            href={`${base}?tab=${key}`}
            aria-current={tab === key ? "page" : undefined}
          >
            {label}
          </a>
        ))}
      </nav>
      <section className={s.box} aria-label="Поиск и результаты">
        <form className={s.search} action={base} role="search">
          <input name="tab" type="hidden" value={tab} />
          <label>
            {tab === "users"
              ? "Имя пользователя"
              : tab === "worlds"
                ? "Название мира"
                : "Название записи"}
            <input
              type="search"
              key={tab + q}
              name="q"
              maxLength={100}
              defaultValue={q}
            />
          </label>
          {tab === "users" && (
            <label>
              Роль
              <select name="role" key={role} defaultValue={role}>
                <option value="">Все роли</option>
                {Object.entries(roles).map(([v, l]) => (
                  <option key={v} value={v}>
                    {l}
                  </option>
                ))}
              </select>
            </label>
          )}
          <button type="submit">Найти</button>
          {(q || role || page > 1) && (
            <a href={`${base}?tab=${tab}`}>Сбросить</a>
          )}
        </form>
        {tab === "users" && (
          <p>
            {keeper
              ? "Вы можете назначать и менять старшие роли."
              : "Можно назначать роли до Куратора включительно. Старшие роли меняет Хранитель."}
          </p>
        )}
        {tab === "multiverse" && (
          <p>Только Хранитель может утвердить запись мультивселенной.</p>
        )}
        <h2 id="results" tabIndex={-1}>
          {tabs.find(([v]) => v === tab)?.[1]} · {total}
        </h2>
        {rows.length === 0 && (
          <p>
            {q || role
              ? "Совпадений нет. Измените запрос или сбросьте фильтры."
              : page > 1
                ? "На этой странице нет записей."
                : tab === "worlds" || tab === "users"
                  ? "Здесь пока нет записей."
                  : "Нет заявок, ожидающих решения."}
          </p>
        )}
        <ul>
          {rows.map((r) => (
            <li key={r.id}>
              <div>
                <strong>{r.title}</strong>
                <span>{r.note}</span>
              </div>
              <div className={s.links}>
                {r.links.map(([href, label]) => (
                  <a key={href} href={href} aria-label={`${label}: ${r.title}`}>
                    {label}
                  </a>
                ))}
              </div>
            </li>
          ))}
        </ul>
        {(pages > 1 || page > 1) && (
          <nav aria-label="Страницы" className={s.links}>
            {page > 1 && (
              <a href={link(Math.max(1, Math.min(page - 1, pages)))}>← Назад</a>
            )}
            Страница {page}
            {page < pages && <a href={link(page + 1)}>Далее →</a>}
          </nav>
        )}
      </section>
      <nav className={s.tools} aria-label="Инструменты архива">
        {[
          [CABINET.queue, "Очередь заявок"],
          [CABINET.history, "История изменений"],
          [cms + "entities", "Записи ↗"],
          [cms + "media", "Медиатека ↗"],
          [cms + "users/create", "Добавить пользователя ↗"],
          [CABINET.admin, "Админ-панель ↗"],
        ].map(([href, label]) => (
          <a key={href} href={href}>
            {label}
          </a>
        ))}
      </nav>
      <p>↗ Откроется админ-панель в этой же вкладке.</p>
    </main>
  );
}
