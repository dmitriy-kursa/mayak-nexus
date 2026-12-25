/** Справочник адресов и названий разделов кабинета. */
export const CABINET = {
  desk: "/workspace",
  worlds: "/workspace/worlds",
  /** Единая форма заявки: новые записи и правки канона в одной заявке. */
  create: "/workspace/create",
  materials: "/workspace/materials",
  /** История изменений записей мира: кто, когда и что менял. */
  history: "/workspace/history",
  /** Старый адрес «Пакетов заявок» — оставлен для перенаправления. */
  applications: "/workspace/applications",
  openings: "/workspace/openings",
  received: "/workspace/openings/received",
  decisions: "/workspace/decisions",
  queue: "/review",
  approvals: "/workspace/approvals",
  summary: "/workspace/curator",
  chronicle: "/workspace/curator/chronicle",
  catalog: "/worlds",
  admin: "/admin",
  profile: "/profile",
} as const;

export const TITLES = {
  worlds: "Мои миры",
  create: "Новая заявка",
  materials: "Мои заявки",
  history: "История изменений",
  openings: "Доступы",
  received: "Доступы · Полученные",
  issued: "Доступы · Выданные",
  decisions: "Центр решений",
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

/** Разделы «Центра решений» (якоря на странице). */
export type DecisionSection = "single" | "bundles" | "approvals";

/** Адрес «Центра решений» с фильтром по миру и якорем раздела. */
export const decisionsHref = (
  world?: string | null,
  section?: DecisionSection,
) => {
  const base = world
    ? `${CABINET.decisions}?world=${encodeURIComponent(world)}`
    : CABINET.decisions;
  return section ? `${base}#${section}` : base;
};

/**
 * Адрес очереди заявок. `entity` / `application` — карточка, к которой нужно
 * перейти: `/review` сам найдёт её страницу и якорь.
 */
export const reviewHref = ({
  world,
  page,
  entity,
  application,
}: {
  world?: string | null;
  page?: number;
  entity?: number;
  application?: number;
} = {}) => {
  const params = new URLSearchParams();
  if (world) params.set("world", world);
  if (page && page > 1) params.set("page", String(page));
  if (entity) params.set("entity", String(entity));
  if (application) params.set("application", String(application));
  const search = params.toString();
  return search ? `${CABINET.queue}?${search}` : CABINET.queue;
};
