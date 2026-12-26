import { notFound, redirect } from "next/navigation";
import { atLeast } from "@/access";
import { CABINET } from "@/lib/cabinet";
import { entityType } from "@/lib/entities";
import { session } from "../../../session";
import { worldsFor } from "../materials/model";
import s from "../materials/desk.module.css";
import { Chips, Crumbs, PageHead } from "../../_ui/parts";

export const dynamic = "force-dynamic";
export const metadata = {
  title: "История изменений · Маяк Междумирье",
  robots: { index: false },
};

const refId = (value: unknown): number => {
  const id = Number(
    typeof value === "object" && value ? (value as { id?: unknown }).id : value,
  );
  return Number.isSafeInteger(id) && id > 0 ? id : 0;
};

const stampOf = (value: unknown) => {
  const time = new Date(String(value ?? "")).getTime();
  return Number.isNaN(time) ? 0 : time;
};

const dateTime = (value: unknown) => {
  const date = new Date(String(value ?? ""));
  if (Number.isNaN(date.getTime())) return "";
  return (
    date.toLocaleString("ru-RU", {
      timeZone: "UTC",
      day: "numeric",
      month: "short",
      year: "numeric",
      hour: "2-digit",
      minute: "2-digit",
    }) + " UTC"
  );
};

/** Сколько изменений показываем на одном экране. */
const LIMIT = 200;

type Row = {
  entityId: number;
  name: string;
  slug: string;
  type: string;
  world: number;
  action: string;
  note: string;
  by: string;
  at: string;
  time: number;
};

export default async function HistoryPage({
  searchParams,
}: {
  searchParams: Promise<{ scope?: string }>;
}) {
  const q = await searchParams;
  const { payload, user } = await session();
  if (!user) redirect("/login?next=/workspace/history");
  if (!atLeast(user, "gm")) notFound();

  const worlds = await worldsFor(payload, user);
  const worldIds = worlds.map((w) => w.id);
  const worldName = new Map<number, string>(worlds.map((w) => [w.id, w.name]));
  const worldSlug = new Map<number, string>(
    worlds.map((w) => [w.id, String(w.slug ?? "")]),
  );

  const entities = worldIds.length
    ? ((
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
              { world: { in: worldIds } },
              { _status: { equals: "published" } },
            ],
          },
          select: {
            name: true,
            slug: true,
            type: true,
            world: true,
            reviewLog: true,
            updatedAt: true,
          },
        })
      ).docs as any[])
    : [];

  const myName = String((user as any).displayName ?? "");
  const all: Row[] = [];
  for (const entity of entities) {
    const log: any[] = Array.isArray(entity.reviewLog)
      ? entity.reviewLog
      : [];
    for (const entry of log) {
      if (!entry || typeof entry !== "object") continue;
      all.push({
        entityId: Number(entity.id),
        name: String(entity.name ?? ""),
        slug: String(entity.slug ?? ""),
        type: String(entity.type ?? ""),
        world: refId(entity.world),
        action: String(entry.action ?? ""),
        note: String(entry.note ?? ""),
        by: String(entry.by ?? ""),
        at: String(entry.at ?? ""),
        time: stampOf(entry.at) || stampOf(entity.updatedAt),
      });
    }
  }
  all.sort((a, b) => b.time - a.time);

  // «Мои записи» — изменения, которые внёс я; «Остальные записи» — всё,
  // что изменили другие пользователи; «Все записи» — вместе.
  const mine = all.filter((row) => row.by && row.by === myName);
  const others = all.filter((row) => !(row.by && row.by === myName));
  const scope =
    q.scope === "mine" ? "mine" : q.scope === "others" ? "others" : "all";
  const rows = scope === "mine" ? mine : scope === "others" ? others : all;

  const href = (value: "mine" | "all" | "others") =>
    value === "all" ? CABINET.history : `${CABINET.history}?scope=${value}`;

  return (
    <main className={`${s.main} ${s.logPage}`}>
      <Crumbs />
      <PageHead
        title="История изменений"
        lead="Кто, когда и что менял в записях ваших миров: правки, решения Куратора и канонизация. Фильтр отделяет ваши изменения от изменений других пользователей."
      />
      <Chips
        label="Какие изменения показывать"
        items={[
          {
            href: href("mine"),
            label: "Мои записи",
            count: mine.length,
            current: scope === "mine",
          },
          {
            href: href("all"),
            label: "Все записи",
            count: all.length,
            current: scope === "all",
          },
          {
            href: href("others"),
            label: "Остальные записи",
            count: others.length,
            current: scope === "others",
          },
        ]}
      />

      {rows.length === 0 && (
        <section className={s.card}>
          <h2>
            {scope === "mine"
              ? "Ваших изменений пока нет"
              : scope === "others"
                ? "Другие пользователи пока ничего не меняли"
                : "Изменений пока нет"}
          </h2>
          <p>
            {scope === "all"
              ? "Здесь появится история: каждая правка записи, решение Куратора и канонизация."
              : "Выберите другой фильтр, чтобы увидеть остальные изменения."}
          </p>
        </section>
      )}

      {rows.slice(0, LIMIT).map((row, index) => {
        const slug = worldSlug.get(row.world) ?? "";
        const link =
          slug && row.slug
            ? `/worlds/${encodeURIComponent(slug)}/${encodeURIComponent(row.slug)}`
            : "";
        const typeLabel = entityType(row.type)?.singular ?? "";
        return (
          <section className={s.card} key={`${row.entityId}:${index}`}>
            <small>
              {worldName.get(row.world) ?? "Архив"}
              {typeLabel ? ` · ${typeLabel}` : ""}
              {row.at ? ` · ${dateTime(row.at)}` : ""}
              {row.by ? ` · ${row.by}` : ""}
            </small>
            <h2>
              {link ? <a href={link}>{row.name}</a> : row.name}
            </h2>
            <p>
              <b>{row.action || "Изменение"}</b>
              {row.note ? ` — ${row.note}` : ""}
            </p>
          </section>
        );
      })}

      {rows.length > LIMIT && (
        <p className={s.hint}>
          Показаны последние {LIMIT} изменений из {rows.length}.
        </p>
      )}
    </main>
  );
}
