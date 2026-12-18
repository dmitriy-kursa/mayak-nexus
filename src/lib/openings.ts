import type { Payload } from "payload";
import { parseClosedFragments } from "./closedFragments";

/**
 * Материалы, открытые пользователю выданными Открытиями.
 * Ключи фрагментов уникальны только внутри своего документа, поэтому
 * для фрагментов храним мир и запись, к которым они относятся.
 */
export type OpenedFragment = {
  entity: number | null;
  key: string;
  world: number | null;
};

export type OpenedMaterials = {
  entities: number[];
  fragments: OpenedFragment[];
  openingIds: number[];
};

const idOf = (value: unknown): number | null => {
  const id = Number(
    typeof value === "object" && value ? (value as { id?: unknown }).id : value,
  );
  return Number.isSafeInteger(id) && id > 0 ? id : null;
};

const cacheOf = (host?: object): Map<string, unknown> | null => {
  if (!host) return null;
  const ctx = host as Record<string, unknown>;
  if (!(ctx.__worldCache instanceof Map))
    ctx.__worldCache = new Map<string, unknown>();
  return ctx.__worldCache as Map<string, unknown>;
};

/** Активные выдачи пользователя: записи и ключи фрагментов. */
export async function openedMaterials(
  payload: Payload,
  userId: string | number,
  cacheHost?: object,
): Promise<OpenedMaterials> {
  const cache = cacheOf(cacheHost);
  const cacheKey = `opened:${userId}`;
  if (cache?.has(cacheKey)) return cache.get(cacheKey) as OpenedMaterials;

  const empty: OpenedMaterials = { entities: [], fragments: [], openingIds: [] };
  const grants = await payload.find({
    collection: "grants",
    overrideAccess: true,
    depth: 0,
    limit: 0,
    pagination: false,
    where: {
      and: [{ user: { equals: userId } }, { revoked: { not_equals: true } }],
    },
    select: { revoked: true, opening: true },
  });
  const openingIds = [
    ...new Set(
      grants.docs
        .map((g: any) => idOf(g?.opening))
        .filter((id): id is number => id !== null),
    ),
  ];
  if (!openingIds.length) {
    cache?.set(cacheKey, empty);
    return empty;
  }

  const openings = await payload.find({
    collection: "openings",
    overrideAccess: true,
    depth: 0,
    limit: 0,
    pagination: false,
    where: { id: { in: openingIds } },
    select: { entities: true, fragments: true, world: true },
  });
  const entities = new Set<number>();
  const fragments: OpenedFragment[] = [];
  for (const opening of openings.docs as any[]) {
    const world = idOf(opening?.world);
    for (const ref of opening?.entities ?? []) {
      const id = idOf(ref);
      if (id) entities.add(id);
    }
    for (const row of opening?.fragments ?? []) {
      const key = String(row?.key ?? "").trim();
      if (!key) continue;
      fragments.push({ entity: idOf(row?.entity), key, world });
    }
  }
  const result: OpenedMaterials = {
    entities: [...entities],
    fragments,
    openingIds,
  };
  cache?.set(cacheKey, result);
  return result;
}

/** Ключи фрагментов, открытые пользователю для записи (или для описания мира). */
export function openedKeysFor(
  materials: OpenedMaterials,
  target: { entityId?: number; worldId?: number },
): string[] {
  const keys = new Set<string>();
  for (const fragment of materials.fragments) {
    if (target.entityId !== undefined) {
      if (fragment.entity === target.entityId) keys.add(fragment.key);
    } else if (
      target.worldId !== undefined &&
      fragment.entity === null &&
      fragment.world === target.worldId
    ) {
      keys.add(fragment.key);
    }
  }
  return [...keys];
}

/** Собирает строку [closed:ключ]текст[/closed] только из разрешённых ключей. */
export function fragmentsSource(
  source: string | null | undefined,
  keys: readonly string[],
): string | null {
  if (!keys.length) return null;
  const all = parseClosedFragments(source);
  if (!all) return null;
  const lines: string[] = [];
  for (const key of new Set(keys)) {
    const text = all.get(key);
    if (text !== undefined) lines.push(`[closed:${key}]${text}[/closed]`);
  }
  return lines.length ? lines.join("\n") : null;
}
