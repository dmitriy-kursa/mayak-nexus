import type { Access, FieldAccess, PayloadRequest, Where } from "payload";

export type Role = "initiate" | "gm" | "curator" | "admin" | "lorekeeper";
export type Stage = "draft" | "approved" | "canon";
export type Visibility = "public" | "closed" | "gm" | "secret" | "owner";

/** Вес роли. Гость — 0, аккаунта нет. */
const RANK: Record<Role, number> = {
  initiate: 1,
  gm: 2,
  curator: 3,
  admin: 4,
  lorekeeper: 5,
};

const rank = (user: any): number =>
  user?.role ? (RANK[user.role as Role] ?? 0) : 0;

export const atLeast = (user: any, role: Role): boolean =>
  rank(user) >= RANK[role];

// ---------- Базовые проверки ----------

export const isLoggedIn: Access = ({ req: { user } }) => Boolean(user);

/** Мастер и выше. */
export const isStaff: Access = ({ req: { user } }) => atLeast(user, "gm");

/** Куратор и выше. */
export const isCurator: Access = ({ req: { user } }) =>
  atLeast(user, "curator");

/** Админ и выше. */
export const isAdmin: Access = ({ req: { user } }) => atLeast(user, "admin");

/** Только Хранитель. */
export const isOwner: Access = ({ req: { user } }) =>
  atLeast(user, "lorekeeper");

/**
 * Доступ в админ-панель.
 * Строго boolean — тип Access допускает ещё и Where.
 */
export const isAdminPanel = ({
  req: { user },
}: {
  req: { user?: unknown };
}): boolean => atLeast(user, "admin");

// ---------- Миры: кем управляется и куда выдан допуск ----------

/**
 * ID миров по полю-связи с пользователем.
 * Кешируется на время запроса — иначе на каждый документ списка
 * уходил бы отдельный SQL.
 */
const idsByField = async (
  req: PayloadRequest,
  field: "curators" | "masters" | "closedAccess",
  userId: string | number,
): Promise<(string | number)[]> => {
  const ctx = req as any;
  if (!(ctx.__worldCache instanceof Map)) ctx.__worldCache = new Map();

  const key = `${field}:${userId}`;
  const cache: Map<string, (string | number)[]> = ctx.__worldCache;
  if (cache.has(key)) return cache.get(key)!;

  const res = await req.payload.find({
    collection: "worlds",
    where: {
      and: [
        { _status: { equals: "published" } },
        { [field]: { in: [userId] } },
      ],
    } as Where,
    overrideAccess: true,
    select: { slug: true },
    depth: 0,
    limit: 0,
    pagination: false,
  });

  const ids = res.docs.map((d: any) => d.id);
  cache.set(key, ids);
  return ids;
};

/** Миры, где пользователь — куратор. */
export const curatedWorldIds = (req: PayloadRequest, userId: string | number) =>
  idsByField(req, "curators", userId);

/** Миры, где пользователю выдан допуск к закрытому слою. */
export const grantedWorldIds = (req: PayloadRequest, userId: string | number) =>
  idsByField(req, "closedAccess", userId);

/** ID мира из документа — поле может прийти и объектом, и числом. */
export const worldIdOf = (doc: any): string | number | null => {
  const w = doc?.world;
  if (!w) return null;
  return typeof w === "object" ? w.id : w;
};

export async function assignments(req: PayloadRequest) {
  const u = req.user;
  if (!u || !atLeast(u, "gm")) return { lead: [], team: [] };
  const lead = atLeast(u, "curator") ? await curatedWorldIds(req, u.id) : [];
  return {
    lead,
    team: [...new Set([...lead, ...(await idsByField(req, "masters", u.id))])],
  };
}
export const hasID = (ids: readonly (number | string)[], id: unknown) =>
  ids.some((x) => String(x) === String(id));
export async function onTeam(req: PayloadRequest, id: unknown) {
  return atLeast(req.user, "admin") || hasID((await assignments(req)).team, id);
}
export const gmField: FieldAccess = ({ req, doc }) =>
  onTeam(req, worldIdOf(doc));
export const gmSelfField: FieldAccess = ({ req, doc }) => onTeam(req, doc?.id);
export const curatorField: FieldAccess = async ({ req, doc }) =>
  atLeast(req.user, "admin") ||
  hasID((await assignments(req)).lead, worldIdOf(doc));
export const curatorSelfField: FieldAccess = async ({ req, doc }) =>
  atLeast(req.user, "admin") || hasID((await assignments(req)).lead, doc?.id);
export const ownerField: FieldAccess = ({ req }) =>
  atLeast(req.user, "lorekeeper");
export const adminField: FieldAccess = ({ req }) => atLeast(req.user, "admin");
const live: Where = { _status: { equals: "published" } };
const published: Where = { and: [live, { needsChanges: { equals: false } }] };
const notOwner: Where = { visibility: { not_equals: "owner" } };
const onlyDraft = (id: number): Where => ({
  and: [
    {
      or: [
        { _status: { equals: "draft" } },
        { needsChanges: { equals: true } },
      ],
    },
    { author: { equals: id } },
  ],
});
export const readStaged: Access = async ({ req }) => {
  const u = req.user;
  if (atLeast(u, "lorekeeper")) return true;
  if (u && atLeast(u, "admin"))
    return { and: [notOwner, { or: [published, onlyDraft(u.id)] }] };
  const { lead, team } = await assignments(req);
  const closed = u ? [...team, ...(await grantedWorldIds(req, u.id))] : [];
  const visible: Where[] = [{ visibility: { equals: "public" } }];
  for (const [layer, ids] of [
    ["closed", closed],
    ["gm", team],
    ["secret", lead],
  ] as const) {
    if (ids.length)
      visible.push({
        and: [{ visibility: { equals: layer } }, { world: { in: ids } }],
      });
  }
  const rules: Where[] = [
    { and: [published, { stage: { equals: "canon" } }, { or: visible }] },
  ];
  if (u) {
    rules.push(onlyDraft(u.id));
    const editors: Where[] = [{ author: { equals: u.id } }];
    if (lead.length) editors.push({ world: { in: lead } });
    rules.push({
      and: [
        published,
        { stage: { in: ["draft", "approved"] } },
        { or: editors },
      ],
    });
  }
  return { and: [notOwner, { or: rules }] };
};
export const canEditStaged: Access = async ({ req }) => {
  const u = req.user;
  if (!u || !atLeast(u, "gm")) return false;
  if (atLeast(u, "lorekeeper")) return true;
  if (atLeast(u, "admin"))
    return { and: [notOwner, { or: [published, onlyDraft(u.id)] }] };
  const { lead, team } = await assignments(req);
  if (!team.length) return false;
  const rules: Where[] = [{ and: [{ world: { in: team } }, onlyDraft(u.id)] }];
  if (lead.length) rules.push({ and: [published, { world: { in: lead } }] });
  return { and: [notOwner, { or: rules }] };
};
/**
 * Удалить запись может Хранитель, а также автор — но только свой черновик
 * или заявку, возвращённую на доработку. Опубликованное не трогаем:
 * его сначала должен снять с очереди Куратор.
 */
export const canDeleteStaged: Access = ({ req }) => {
  const u = req.user;
  if (!u || !atLeast(u, "gm")) return false;
  if (atLeast(u, "lorekeeper")) return true;
  const rule: Where = {
    and: [
      { author: { equals: u.id } },
      {
        or: [
          { _status: { equals: "draft" } },
          { needsChanges: { equals: true } },
        ],
      },
    ],
  };
  return rule;
};

export const readWorld: Access = ({ req: { user } }) => {
  if (atLeast(user, "lorekeeper")) return true;
  if (user && atLeast(user, "admin"))
    return { or: [live, { creators: { in: [user.id] } }] };
  return live;
};
export const canEditWorld: Access = async ({ req }) => {
  if (atLeast(req.user, "admin")) return readWorld({ req });
  const { lead } = await assignments(req);
  return lead.length ? { and: [live, { id: { in: lead } }] } : false;
};

/* ---------- Медиафайлы ---------- */

// Файл наследует ту же лестницу видимости, что и записи мира.
export const readMedia: Access = async ({ req }) => {
  const u = req.user;
  if (atLeast(u, "lorekeeper")) return true;
  if (atLeast(u, "admin"))
    return { visibility: { not_equals: "owner" } } as Where;
  const { lead, team } = u ? await assignments(req) : { lead: [], team: [] };
  const closed = u ? [...team, ...(await grantedWorldIds(req, u.id))] : [];
  const rules: Where[] = [];
  const shown = { unpublished: { equals: false } } as const;
  rules.push({ and: [{ visibility: { equals: "public" } }, shown] });
  if (closed.length)
    rules.push({
      and: [
        { visibility: { equals: "closed" } },
        { world: { in: closed } },
        shown,
      ],
    });
  if (team.length)
    rules.push({
      and: [{ visibility: { equals: "gm" } }, { world: { in: team } }, shown],
    });
  if (lead.length) {
    rules.push({
      and: [
        { visibility: { equals: "secret" } },
        { world: { in: lead } },
        shown,
      ],
    });
    // Файл ещё не канонизированного материала: Куратор видит его раньше.
    rules.push({
      and: [{ unpublished: { equals: true } }, { world: { in: lead } }],
    });
  }
  if (u)
    rules.push({
      and: [
        { unpublished: { equals: true } },
        { uploadedBy: { equals: u.id } },
      ],
    });
  // Общие файлы без мира: видны команде архива, но не гостям.
  if (u && atLeast(u, "gm"))
    rules.push({
      and: [
        { world: { exists: false } },
        { visibility: { not_equals: "owner" } },
        shown,
      ],
    });
  return { or: rules };
};

export const canEditMedia: Access = async ({ req }) => {
  const u = req.user;
  if (!u || !atLeast(u, "gm")) return false;
  if (atLeast(u, "lorekeeper")) return true;
  if (atLeast(u, "admin"))
    return { visibility: { not_equals: "owner" } } as Where;
  const { lead, team } = await assignments(req);
  if (lead.length) return { world: { in: lead } };
  return team.length ? { world: { in: team } } : false;
};

// Менять привязку к миру и уровень видимости может лишь распорядитель мира.
export const mediaField: FieldAccess = async ({ req, doc }) => {
  if (atLeast(req.user, "lorekeeper")) return true;
  const world = worldIdOf(doc);
  if (!world) return atLeast(req.user, "admin");
  return (
    atLeast(req.user, "admin") || hasID((await assignments(req)).lead, world)
  );
};
