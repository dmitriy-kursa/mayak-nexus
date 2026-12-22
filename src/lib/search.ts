import type { Payload } from "payload";
import type { User } from "@/payload-types";
import { atLeast } from "@/access";
import { entityType, entityTypes } from "@/lib/entities";
import { agreedEntityIds, guestTypes } from "@/lib/approvals";
import {
  clipQuery,
  fold,
  fuzzyIn,
  normalize,
  rawTerms,
  termsOf,
  typoBudget,
  wordsOf,
} from "@/lib/searchText";

/**
 * FIND-01 · v0.6.5 — поиск внутри мира и по доступным мирам.
 *
 * Порядок работы (docs/ARCHITECTURE.md): сперва область доступа — миры и записи
 * читаются через Payload с `overrideAccess: false` от имени пользователя;
 * затем текстовый поиск по служебному столбцу `searchText` (только разрешённые поля);
 * затем порядок выдачи и страницы.
 *
 * Если точный текстовый поиск ничего не нашёл, включается запасной проход по
 * доступным кандидатам: он ловит опечатки и перестановки букв. Кандидаты
 * всё равно получены через проверку доступа, поэтому закрытое не выдаётся.
 */

export type SearchScope = "world" | "all";
export type SearchMatched = "name" | "alias" | "code" | "tag" | "text";

export type SearchHit = {
  id: number;
  name: string;
  type: string;
  code: string | null;
  summary: string | null;
  worldName: string;
  worldSlug: string;
  guest: boolean;
  href: string | null;
  matched: SearchMatched;
};

export type SearchGroup = {
  type: string;
  label: string;
  glyph: string;
  items: SearchHit[];
};

export type SearchResult = {
  q: string;
  scope: SearchScope;
  type: string;
  world: { id: number; name: string; slug: string } | null;
  groups: SearchGroup[];
  total: number;
  page: number;
  pages: number;
  create: { href: string; label: string } | null;
};

type SearchWorldDoc = {
  id: number;
  name?: string | null;
  slug?: string | null;
  curators?: unknown;
  masters?: unknown;
};

type SearchDoc = {
  id: number;
  name?: string | null;
  slug?: string | null;
  type?: string | null;
  code?: string | null;
  aliases?: string | null;
  summary?: string | null;
  tags?: { tag?: string | null }[] | null;
  searchText?: string | null;
  world?: number | { id: number; name?: string | null; slug?: string | null } | null;
};

export type SearchQuery = {
  q?: unknown;
  scope?: unknown;
  worldSlug?: unknown;
  type?: unknown;
  page?: unknown;
};

const PER_PAGE = 10;
/** Сколько совпадений точного поиска забираем за раз для сортировки по весу. */
const CANDIDATES = 200;
/** Сколько доступных записей просматриваем запасным проходом по опечаткам. */
const FUZZY_LIMIT = 300;
const SUMMARY_MAX = 180;

const SELECT = {
  name: true,
  slug: true,
  type: true,
  code: true,
  aliases: true,
  summary: true,
  tags: true,
  searchText: true,
  world: true,
} as any;

const EMPTY = (
  q: string,
  scope: SearchScope,
  type: string,
  world: SearchResult["world"] = null,
  create: SearchResult["create"] = null,
): SearchResult => ({
  q,
  scope,
  type,
  world,
  groups: [],
  total: 0,
  page: 1,
  pages: 0,
  create,
});

const emptyList = (value: unknown): any[] => (Array.isArray(value) ? value : []);

const worldRefId = (doc: SearchDoc): number | null => {
  const w = doc.world;
  if (typeof w === "object" && w) return w.id;
  return typeof w === "number" ? w : null;
};

const hasId = (list: unknown, id: number | string) =>
  emptyList(list).some((item) =>
    (typeof item === "object" && item ? (item as { id?: unknown }).id : item) === id,
  );

/** Кто может завести запись в этом мире (как в правилах коллекции Entities). */
function canCreateFor(user: User | null, world: SearchWorldDoc | null): SearchResult["create"] {
  if (!user || !world || !atLeast(user, "gm")) return null;
  const allowed =
    atLeast(user, "admin") ||
    (user.role === "curator"
      ? hasId(world.curators, user.id)
      : hasId(world.masters, user.id));
  if (!allowed) return null;
  return { href: `/workspace/materials?new=${world.id}`, label: "Создать запись" };
}

const clip = (text: string, max: number) => {
  const value = String(text ?? "").trim();
  return value.length > max ? value.slice(0, max - 1).trimEnd() + "…" : value;
};

/**
 * Опубликованный мир по адресу. Служебный список команды читается без проверки
 * доступа — он нужен только серверу, чтобы решить, показывать ли «Создать».
 * Опубликованные миры и так видны всем (readWorld), черновики сюда не попадают.
 */
async function resolveWorld(payload: Payload, slug: string): Promise<SearchWorldDoc | null> {
  const res = await payload.find({
    collection: "worlds",
    overrideAccess: true,
    draft: false,
    depth: 0,
    limit: 1,
    where: {
      and: [{ slug: { equals: slug } }, { _status: { equals: "published" } }],
    },
    select: { name: true, slug: true, curators: true, masters: true },
  });
  return (res.docs[0] as SearchWorldDoc | undefined) ?? null;
}

type BaseOpts = {
  worldId: number | null;
  guests: number[];
  type: string;
};

function baseConditions({ worldId, guests, type }: BaseOpts): any[] {
  const conditions: any[] = [
    { _status: { equals: "published" } },
    { stage: { equals: "canon" } },
    // REV-01: документы-предложения в поиск не попадают — ищется изменённая запись.
    { proposalFor: { equals: null } },
  ];
  if (worldId !== null) {
    conditions.push(
      guests.length
        ? {
            or: [
              { world: { equals: worldId } },
              { and: [{ id: { in: guests } }, { type: { in: guestTypes } }] },
            ],
          }
        : { world: { equals: worldId } },
    );
  }
  if (type) conditions.push({ type: { equals: type } });
  return conditions;
}

/** Условие SQL-поиска: каждый термин должен встретиться хотя бы в одном разрешённом поле. */
function textConditions(terms: string[]): any[] {
  return terms.map((term) => ({
    or: [
      { name: { contains: term } },
      { aliases: { contains: term } },
      { code: { contains: term } },
      { searchText: { contains: term } },
    ],
  }));
}

const order: SearchMatched[] = ["name", "alias", "code", "tag", "text"];

/**
 * Вес точного совпадения: сначала название, псевдоним, код и метка, затем текст.
 * `matched` — самое сильное поле, в котором нашёлся хоть один термин.
 */
function scoreExact(doc: SearchDoc, terms: string[]): { matched: SearchMatched; score: number } {
  const name = normalize(doc.name ?? "");
  const aliases = normalize(doc.aliases ?? "");
  const code = normalize(doc.code ?? "");
  const foldedCode = fold(doc.code ?? "");
  const tags = normalize(emptyList(doc.tags).map((row: any) => row?.tag ?? "").join(" "));
  const text = doc.searchText ?? "";

  let matched: SearchMatched = "text";
  let score = 0;
  for (const term of terms) {
    let best = 1;
    let field: SearchMatched = "text";
    if (name.includes(term)) {
      best = name === term ? 7 : name.startsWith(term) ? 5 : 4;
      field = "name";
    } else if (aliases.includes(term)) {
      best = 3;
      field = "alias";
    } else if (code.includes(term) || (foldedCode && foldedCode.includes(fold(term)))) {
      best = 3;
      field = "code";
    } else if (tags.includes(term)) {
      best = 2;
      field = "tag";
    }
    score += best;
    if (order.indexOf(field) < order.indexOf(matched)) matched = field;
  }
  return { matched, score };
}

type Row = { doc: SearchDoc; matched: SearchMatched };

/** Собирает из строк выдачи группы по типам с указанием мира. */
function groupRows(
  rows: Row[],
  worlds: Map<number, { id: number; name: string; slug: string }>,
  scope: SearchScope,
  world: SearchResult["world"],
): SearchGroup[] {
  const byType = new Map<string, SearchHit[]>();
  for (const { doc, matched } of rows) {
    const type = doc.type ?? "";
    if (!entityType(type)) continue;
    const homeId = worldRefId(doc);
    const home = homeId !== null ? worlds.get(homeId) ?? null : null;
    const homeSlug = home?.slug ?? "";
    const slug = doc.slug ?? "";
    const guest = !!world && homeId !== null && homeId !== world.id;
    const base =
      scope === "world" && world
        ? `/worlds/${encodeURIComponent(world.slug)}`
        : `/worlds/${encodeURIComponent(homeSlug)}`;
    const hit: SearchHit = {
      id: doc.id,
      name: doc.name ?? "Без названия",
      type,
      code: doc.code ?? null,
      summary: doc.summary ? clip(doc.summary, SUMMARY_MAX) : null,
      worldName: home?.name ?? "",
      worldSlug: homeSlug,
      guest,
      href: slug ? `${base}/${encodeURIComponent(slug)}` : null,
      matched,
    };
    const bucket = byType.get(type);
    if (bucket) bucket.push(hit);
    else byType.set(type, [hit]);
  }
  return entityTypes
    .filter((item) => byType.has(item.value))
    .map((item) => ({
      type: item.value,
      label: item.label,
      glyph: item.glyph,
      items: byType.get(item.value)!,
    }));
}

/** Названия и адреса миров для найденных записей — только доступные пользователю. */
async function loadWorlds(
  payload: Payload,
  user: User | null,
  rows: Row[],
): Promise<Map<number, { id: number; name: string; slug: string }>> {
  const ids = [
    ...new Set(
      rows
        .map(({ doc }) => worldRefId(doc))
        .filter((id): id is number => typeof id === "number"),
    ),
  ];
  const map = new Map<number, { id: number; name: string; slug: string }>();
  if (!ids.length) return map;
  const res = await payload
    .find({
      collection: "worlds",
      user: user ?? undefined,
      overrideAccess: false,
      draft: false,
      depth: 0,
      limit: 0,
      pagination: false,
      where: { id: { in: ids } },
      select: { name: true, slug: true },
    })
    .catch(() => null);
  for (const doc of (res?.docs ?? []) as SearchWorldDoc[]) {
    map.set(doc.id, { id: doc.id, name: doc.name ?? "", slug: doc.slug ?? "" });
  }
  return map;
}

/**
 * Запасной проход по опечаткам: среди доступных записей ищем слова, близкие к терминам.
 * Возвращает строки, отсортированные по числу опечаток, затем по названию.
 */
async function fuzzyRows(
  payload: Payload,
  user: User | null,
  base: any[],
  terms: string[],
): Promise<Row[]> {
  if (!terms.some((term) => typoBudget(term) > 0)) return [];
  const res = await payload.find({
    collection: "entities",
    user: user ?? undefined,
    overrideAccess: false,
    draft: false,
    depth: 0,
    limit: FUZZY_LIMIT,
    pagination: false,
    sort: "name",
    where: { and: base },
    select: SELECT,
  });
  const rows: (Row & { distance: number })[] = [];
  for (const rawDoc of res.docs) {
    const doc = rawDoc as unknown as SearchDoc;
    const nameWords = wordsOf(doc.name ?? "");
    const aliasWords = wordsOf(doc.aliases ?? "");
    const tagWords = wordsOf(emptyList(doc.tags).map((row: any) => row?.tag ?? "").join(" "));
    const codeFolds = [fold(doc.code ?? "")].filter(Boolean);
    const contentWords = wordsOf(doc.searchText ?? "");
    let total = 0;
    let matched: SearchMatched | null = null;
    let ok = true;
    for (const term of terms) {
      let best = -1;
      let field: SearchMatched | null = null;
      const fields: [SearchMatched, number][] = [
        ["name", fuzzyIn(nameWords, term)],
        ["alias", fuzzyIn(aliasWords, term)],
        ["code", fuzzyIn(codeFolds, fold(term))],
        ["tag", fuzzyIn(tagWords, term)],
      ];
      for (const [label, d] of fields) {
        if (d >= 0 && (best === -1 || d < best)) {
          best = d;
          field = label;
        }
      }
      if (best < 0) {
        const d = fuzzyIn(contentWords, term, true);
        if (d >= 0) {
          best = d + 1;
          field = "text";
        }
      }
      if (best < 0 || !field) {
        ok = false;
        break;
      }
      total += best;
      if (!matched || order.indexOf(field) < order.indexOf(matched)) matched = field;
    }
    if (ok && matched) rows.push({ doc, matched, distance: total });
  }
  rows.sort(
    (a, b) =>
      a.distance - b.distance ||
      (a.doc.name ?? "").localeCompare(b.doc.name ?? "", "ru"),
  );
  return rows.map(({ doc, matched }) => ({ doc, matched }));
}

/**
 * Поиск по доступным записям.
 * `scope: "world"` — только выбранный мир (включая согласованных гостей из других миров),
 * `scope: "all"` — все доступные пользователю миры.
 */
export async function searchRecords(
  payload: Payload,
  user: User | null,
  query: SearchQuery,
): Promise<SearchResult> {
  const q = clipQuery(query.q);
  const wantedScope: SearchScope = query.scope === "world" ? "world" : "all";
  const slug = typeof query.worldSlug === "string" ? query.worldSlug.trim().slice(0, 80) : "";
  const wantedType =
    typeof query.type === "string" && entityTypes.some((item) => item.value === query.type)
      ? query.type
      : "";
  const pageNumber =
    typeof query.page === "number"
      ? Math.floor(query.page)
      : typeof query.page === "string" && /^[1-9]\d{0,3}$/.test(query.page)
        ? Number(query.page)
        : 1;
  const page = Number.isFinite(pageNumber) && pageNumber > 0 ? pageNumber : 1;

  const worldDoc = wantedScope === "world" && slug ? await resolveWorld(payload, slug) : null;
  // Мир не найден или не опубликован — поиск по нему ничего не показывает.
  if (wantedScope === "world" && !worldDoc) {
    return EMPTY(q, "world", wantedType, null);
  }
  const scope: SearchScope = wantedScope === "world" && worldDoc ? "world" : "all";
  const world: SearchResult["world"] = worldDoc
    ? { id: worldDoc.id, name: worldDoc.name ?? "", slug: worldDoc.slug ?? slug }
    : null;
  const create = canCreateFor(user, scope === "world" ? worldDoc : null);

  if (!q) return { ...EMPTY(q, scope, wantedType, world, create), page: 1 };
  const raw = rawTerms(q);
  const terms = termsOf(q);
  if (!raw.length || !terms.length) return { ...EMPTY(q, scope, wantedType, world, create), page: 1 };

  const guests = world ? await agreedEntityIds(payload, world.id) : [];
  const base = baseConditions({ worldId: world?.id ?? null, guests, type: wantedType });
  const where = { and: [...base, ...textConditions(raw)] };

  const total = (
    await payload.count({
      collection: "entities",
      user: user ?? undefined,
      overrideAccess: false,
      where,
    })
  ).totalDocs;

  let rows: Row[] = [];
  let pages = total > 0 ? Math.max(1, Math.ceil(total / PER_PAGE)) : 0;
  const safePage = pages ? Math.min(page, pages) : 1;

  if (total > 0 && total <= CANDIDATES) {
    const res = await payload.find({
      collection: "entities",
      user: user ?? undefined,
      overrideAccess: false,
      draft: false,
      depth: 0,
      limit: CANDIDATES,
      pagination: false,
      sort: "name",
      where,
      select: SELECT,
    });
    const scored = (res.docs as unknown as SearchDoc[]).map((doc) => ({
      doc,
      ...scoreExact(doc, terms),
    }));
    scored.sort(
      (a, b) =>
        b.score - a.score ||
        (a.doc.name ?? "").localeCompare(b.doc.name ?? "", "ru"),
    );
    rows = scored
      .slice((safePage - 1) * PER_PAGE, safePage * PER_PAGE)
      .map(({ doc, matched }) => ({ doc, matched }));
  } else if (total > CANDIDATES) {
    // Слишком много совпадений — не сортируем по весу, а берём страницу базы.
    const res = await payload.find({
      collection: "entities",
      user: user ?? undefined,
      overrideAccess: false,
      draft: false,
      depth: 0,
      limit: PER_PAGE,
      page: safePage,
      sort: "name",
      where,
      select: SELECT,
    });
    rows = (res.docs as unknown as SearchDoc[]).map((doc) => ({
      doc,
      matched: scoreExact(doc, terms).matched,
    }));
    pages = res.totalPages || pages;
  } else {
    // Точный поиск пуст — пробуем опечатки среди доступных записей.
    const fuzzy = await fuzzyRows(payload, user, base, terms);
    if (fuzzy.length) {
      rows = fuzzy.slice((safePage - 1) * PER_PAGE, safePage * PER_PAGE);
      pages = Math.ceil(fuzzy.length / PER_PAGE);
      const worlds = await loadWorlds(payload, user, rows);
      return {
        q,
        scope,
        type: wantedType,
        world,
        groups: groupRows(rows, worlds, scope, world),
        total: fuzzy.length,
        page: safePage,
        pages,
        create,
      };
    }
    return { ...EMPTY(q, scope, wantedType, world, create), page: 1 };
  }

  const worlds = await loadWorlds(payload, user, rows);
  return {
    q,
    scope,
    type: wantedType,
    world,
    groups: groupRows(rows, worlds, scope, world),
    total,
    page: safePage,
    pages,
    create,
  };
}
