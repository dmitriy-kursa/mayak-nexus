"use client";
import { usePathname } from "next/navigation";
import c from "../cabinet.module.css";

const RANK: Record<string, number> = {
  initiate: 1,
  gm: 2,
  curator: 3,
  admin: 4,
  lorekeeper: 5,
};

type Item = {
  href: string;
  label: string;
  count?: number | null;
  match: (path: string) => boolean;
};

export function CabinetNav({
  role,
  counts,
}: {
  role: string;
  counts: {
    worlds: number | null;
    materials: number | null;
    received: number | null;
    queue: number | null;
    applications: number | null;
    approvals: number | null;
    decisions: number | null;
  };
}) {
  const path = usePathname();
  const rank = RANK[role] ?? 0;

  const mine: Item[] = [
    {
      href: "/workspace",
      label: "Рабочий стол",
      match: (p) => p === "/workspace",
    },
    {
      href: "/workspace/worlds",
      label: "Мои миры",
      count: counts.worlds,
      match: (p) => p.startsWith("/workspace/worlds"),
    },
  ];
  if (rank >= 2)
    mine.push(
      {
        href: "/workspace/materials",
        label: "Мои материалы",
        count: counts.materials,
        match: (p) => p.startsWith("/workspace/materials"),
      },
      {
        href: "/workspace/quick",
        label: "⚡ Быстрая заявка",
        match: (p) => p.startsWith("/workspace/quick"),
      },
      {
        // TABLE-01 (v0.6.7): стол мастера за партией — записи, карточка, личные заметки.
        href: "/workspace/table",
        label: "Стол мастера",
        match: (p) => p.startsWith("/workspace/table"),
      },
      {
        href: "/workspace/applications",
        label: "Пакеты заявок",
        count: counts.applications,
        match: (p) => p.startsWith("/workspace/applications"),
      },
    );
  mine.push({
    href: "/workspace/openings/received",
    label: "Открытия",
    count: counts.received,
    match: (p) => p.startsWith("/workspace/openings"),
  });

  const curation: Item[] =
    rank >= 3
      ? [
          {
            href: "/workspace/decisions",
            label: "Центр решений",
            count: counts.decisions,
            match: (p) => p.startsWith("/workspace/decisions"),
          },
          {
            href: "/review",
            label: "Очередь заявок",
            count: counts.queue,
            match: (p) => p === "/review" || p.startsWith("/review/"),
          },
          {
            href: "/workspace/approvals",
            label: "Согласования",
            count: counts.approvals,
            match: (p) => p.startsWith("/workspace/approvals"),
          },
          {
            href: "/workspace/curator",
            label: "Сводка миров",
            match: (p) => p === "/workspace/curator",
          },
          {
            href: "/workspace/curator/chronicle",
            label: "Летопись",
            match: (p) => p.startsWith("/workspace/curator/chronicle"),
          },
        ]
      : [];

  // Профиль и админ-панель — в меню пользователя в шапке (Shell): дубли не нужны.
  const archive: Item[] = [
    {
      href: "/worlds",
      label: "Каталог миров",
      match: (p) => p === "/worlds" || p.startsWith("/worlds/"),
    },
  ];

  const group = (label: string, items: Item[]) =>
    items.length ? (
      <div className={c.group} key={label}>
        {label && <small>{label}</small>}
        {items.map((it) => (
          <a
            key={it.href}
            href={it.href}
            className={c.item}
            aria-current={it.match(path) ? "page" : undefined}
          >
            <span>{it.label}</span>
            {typeof it.count === "number" && it.count > 0 && <b>{it.count}</b>}
          </a>
        ))}
      </div>
    ) : null;

  return (
    <aside className={c.nav}>
      <nav aria-label="Разделы кабинета">
        {group("Моё", mine)}
        {group("Куратору", curation)}
        {group("Архив", archive)}
      </nav>
    </aside>
  );
}
