/** Справочник адресов и названий разделов кабинета. */
export const CABINET = {
  desk: "/workspace",
  worlds: "/workspace/worlds",
  materials: "/workspace/materials",
  quick: "/workspace/quick",
  applications: "/workspace/applications",
  openings: "/workspace/openings",
  received: "/workspace/openings/received",
  queue: "/review",
  approvals: "/workspace/approvals",
  summary: "/workspace/curator",
  chronicle: "/workspace/curator/chronicle",
  catalog: "/worlds",
  admin: "/admin",
  profile: "/profile",
} as const;

export const TITLES = {
  desk: "Рабочий стол",
  worlds: "Мои миры",
  materials: "Мои материалы",
  quick: "Быстрая заявка",
  applications: "Пакеты заявок",
  openings: "Открытия",
  received: "Открытия · Полученные",
  issued: "Открытия · Выданные",
  queue: "Очередь заявок",
  approvals: "Согласования",
  summary: "Сводка миров",
  chronicle: "Летопись миров",
  team: "Команда мира",
  catalog: "Каталог миров",
  admin: "Админ-панель",
  profile: "Профиль",
} as const;

/** Адрес страницы команды мира. */
export const teamHref = (slug: string) =>
  `${CABINET.worlds}/${encodeURIComponent(slug)}/team`;
