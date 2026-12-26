import { CABINET, TITLES } from "./cabinet";

/**
 * UI-04 (v0.6.10): один справочник структуры кабинета.
 *
 * Из него строятся и боковая панель, и путь «где я», и подпись раздела над
 * заголовком страницы. Второго списка разделов не заводить: новый пункт
 * добавляется здесь, а страница получает подпись и путь сама.
 */

export type NavGroup = "mine" | "curation" | "control";

/**
 * Группы боковой панели в порядке показа. Подпись группы — она же подпись раздела.
 * v0.6.16: группа «Архив» убрана вместе с пунктом «Каталог миров» — каталог открывается из шапки.
 */
export const NAV_GROUPS: ReadonlyArray<{ key: NavGroup; label: string }> = [
  { key: "control", label: "Управление" },
  { key: "mine", label: "Моё" },
  { key: "curation", label: "Куратору" },
];

export type NavKey = keyof typeof TITLES;

/** Ключи счётчиков, которые приходят из `layout.tsx` кабинета. */
export type CountKey =
  | "worlds"
  | "materials"
  | "received"
  | "queue"
  | "approvals";

export type NavSection = {
  key: NavKey;
  href: string;
  group: NavGroup;
  /** Минимальный ранг роли, с которого раздел виден в боковой панели. */
  rank: number;
  /** Ключ счётчика на пункте панели. */
  count?: CountKey;
  /** Раздел-родитель для пути «где я». */
  parent?: NavKey;
  /** Скрыть из боковой панели (страница есть, пункта нет). */
  inNav?: boolean;
  /** Совпадает только с точным адресом: корень кабинета не поглощает разделы. */
  exact?: boolean;
  /** Дополнительные префиксы адреса, относящиеся к разделу (вкладки и старые ссылки). */
  also?: string[];
};

const RANK = { initiate: 1, gm: 2, curator: 3, admin: 4, lorekeeper: 5 } as const;

export type RoleName = keyof typeof RANK;

export function roleRank(role: string | null | undefined): number {
  return RANK[role as RoleName] ?? RANK.initiate;
}

/** Порядок здесь — порядок пунктов в боковой панели. */
export const NAV_SECTIONS: readonly NavSection[] = [
  // «Создать» — кнопка в панели, а не пункт списка; раздел нужен для пути и подписи страницы.
  { key: "manage", href: CABINET.manage, group: "control", rank: 4 },
  { key: "admin", href: CABINET.admin, group: "control", rank: 4 },
  { key: "create", href: CABINET.create, group: "mine", rank: 2, exact: true, inNav: false },
  // v0.6.16: «Мои заявки» выше «Моих миров» — в кабинет сразу ведут заявки (CABINET.desk → materials).
  {
    key: "materials",
    href: CABINET.materials,
    group: "mine",
    rank: 2,
    count: "materials",
    also: [CABINET.applications],
  },
  { key: "worlds", href: CABINET.worlds, group: "mine", rank: 0, count: "worlds" },
  {
    key: "history",
    href: CABINET.history,
    group: "mine",
    rank: 2,
  },
  {
    // Пункт «Доступы» ведёт на «Полученные»; «Выданные» — вкладка той же страницы.
    key: "openings",
    href: CABINET.received,
    group: "mine",
    rank: 0,
    count: "received",
    also: [CABINET.openings],
  },
  { key: "queue", href: CABINET.queue, group: "curation", rank: 3, count: "queue" },
  { key: "approvals", href: CABINET.approvals, group: "curation", rank: 3, count: "approvals" },
  { key: "summary", href: CABINET.summary, group: "curation", rank: 3, exact: true },
  { key: "chronicle", href: CABINET.chronicle, group: "curation", rank: 3, parent: "summary" },
  // Профиль живёт в меню учётной записи, а не в панели; в структуре он нужен для пути.
  { key: "profile", href: CABINET.profile, group: "mine", rank: 0, inNav: false, exact: true },
];

const byKey = (key: NavKey) =>
  NAV_SECTIONS.find((section) => section.key === key) ?? null;

/** Длина совпавшего префикса или -1, если адрес разделу не принадлежит. */
function matchLength(section: NavSection, pathname: string): number {
  if (section.exact) return pathname === section.href ? section.href.length : -1;
  let best = -1;
  for (const prefix of [section.href, ...(section.also ?? [])]) {
    if (pathname === prefix || pathname.startsWith(prefix + "/")) {
      best = Math.max(best, prefix.length);
    }
  }
  return best;
}

/** Раздел, которому принадлежит адрес: из нескольких префиксов побеждает самый длинный. */
export function navSection(pathname: string): NavSection | null {
  let found: NavSection | null = null;
  let longest = -1;
  for (const section of NAV_SECTIONS) {
    const length = matchLength(section, pathname);
    if (length > longest) {
      longest = length;
      found = section;
    }
  }
  return found;
}

export type NavCrumb = { key: NavKey; label: string; href: string };

/** Путь «где я»: от верхнего раздела к текущему. Подписи — из `TITLES`. */
export function navTrail(pathname: string): NavCrumb[] {
  const trail: NavCrumb[] = [];
  const seen = new Set<NavKey>();
  let section = navSection(pathname);
  while (section && !seen.has(section.key)) {
    seen.add(section.key);
    trail.unshift({ key: section.key, label: TITLES[section.key], href: section.href });
    section = section.parent ? byKey(section.parent) : null;
  }
  return trail;
}

/** Подпись раздела над заголовком страницы — название группы в панели. */
export function navGroupLabel(pathname: string): string | null {
  const section = navSection(pathname);
  if (!section) return null;
  return NAV_GROUPS.find((group) => group.key === section.group)?.label ?? null;
}
