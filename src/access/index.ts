import type { Access, FieldAccess, PayloadRequest, Where } from "payload";
import { openedMaterials } from "../lib/openings";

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
    // v0.6.8: тот же запрос, что и у операции (в транзакции — её соединение).
    // Без req проверка прав открывала второе соединение из пула внутри
    // транзакции: при маленьком пуле это ожидание до таймаута и общий
    // ответ «не опубликовано ничего».
    req,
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
  // REV-01: утверждённое предложение остаётся записью-документом, но в публичный канон
  // не входит — читатель видит изменённую запись-цель, а не сам документ предложения.
  const rules: Where[] = [
    {
      and: [
        published,
        { stage: { equals: "canon" } },
        { proposalFor: { equals: null } },
        { or: visible },
      ],
    },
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
    // Межмировая запись, которую согласует мой мир (v0.6.0): Куратору
    // затронутого мира нужно прочитать её целиком, хотя она из другого мира.
    const cross = await crossworldEntities(req, lead);
    if (cross.length)
      rules.push({
        and: [live, { id: { in: cross } }],
      });
    // Запись канона, выданная пользователю Открытием: видна, пока выдача не отозвана.
    const opened = await openedMaterials(req.payload, u.id, req);
    if (opened.entities.length)
      rules.push({
        and: [
          published,
          { stage: { equals: "canon" } },
          { proposalFor: { equals: null } },
          { id: { in: opened.entities } },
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

/* ---------- Открытия и выдачи ---------- */

/**
 * Кто выдаёт Открытия: команда мира (Куратор и Мастер), Администратор и Хранитель.
 * Создание проверяет мир открытия, изменение и удаление — через Where по мирам команды.
 */
/* ---------- Согласования (v0.6.0) ---------- */

/**
 * Согласования видит Куратор затронутого мира (решать), Куратор домашнего мира
 * (следить за ходом), автор записи и все, кто выше Администратора.
 */
export const readApprovals: Access = async ({ req }) => {
  const u = req.user;
  if (!u) return false;
  if (atLeast(u, "admin")) return true;
  if (!atLeast(u, "gm")) return false;
  const { lead } = await assignments(req);
  const rules: Where[] = [{ author: { equals: u.id } }];
  if (lead.length) rules.push({ world: { in: lead } }, { homeWorld: { in: lead } });
  return { or: rules };
};

/**
 * Решение по согласованию принимает Куратор затронутого мира; Администратор и
 * Хранитель могут поправить документ в админ-панели.
 */
export const decideApprovals: Access = async ({ req }) => {
  const u = req.user;
  if (!u) return false;
  if (atLeast(u, "admin")) return true;
  if (!atLeast(u, "curator")) return false;
  const { lead } = await assignments(req);
  return lead.length ? { world: { in: lead } } : false;
};

/**
 * Записи, которые ждут согласования в мирах пользователя: Куратору затронутого
 * мира нужно читать саму запись, хотя она принадлежит другому миру.
 * Результат кешируется на время запроса.
 */
const crossworldEntities = async (
  req: PayloadRequest,
  worldIds: (string | number)[],
): Promise<number[]> => {
  const ctx = req as any;
  if (!(ctx.__crossCache instanceof Map)) ctx.__crossCache = new Map();
  const key = worldIds.map(String).sort().join(",");
  if (ctx.__crossCache.has(key)) return ctx.__crossCache.get(key);
  let ids: number[] = [];
  if (worldIds.length) {
    const res = await req.payload
      .find({
        collection: "approvals",
        overrideAccess: true,
        depth: 0,
        limit: 0,
        pagination: false,
        where: {
          and: [
            { world: { in: worldIds } },
            { decision: { not_equals: "returned" } },
          ],
        },
        select: { entity: true },
      })
      .catch(() => null);
    ids = [
      ...new Set(
        (res?.docs ?? [])
          .map((row: any) =>
            Number(
              typeof row.entity === "object" && row.entity
                ? row.entity.id
                : row.entity,
            ),
          )
          .filter((id) => Number.isSafeInteger(id) && id > 0),
      ),
    ];
  }
  ctx.__crossCache.set(key, ids);
  return ids;
};

/* ---------- Пакеты заявок (v0.5.1) ---------- */

/**
 * Пакет заявок видит её автор, команда мира (Куратор и Мастер) и Хранитель.
 * Остальным она не нужна: заявка — рабочий документ автора и Куратора.
 */
export const readApplications: Access = async ({ req }) => {
  const u = req.user;
  if (!u) return false;
  if (atLeast(u, "lorekeeper")) return true;
  const rules: Where[] = [{ author: { equals: u.id } }];
  if (atLeast(u, "gm")) {
    const { team } = await assignments(req);
    if (team.length) rules.push({ world: { in: team } });
  }
  return { or: rules };
};
/** Создаёт заявку участник команды мира, Администратор или Хранитель. */
export const createApplications: Access = async ({ req, data }) => {
  const u = req.user;
  if (!u) return false;
  if (atLeast(u, "lorekeeper")) return true;
  if (!atLeast(u, "gm")) return false;
  const { team } = await assignments(req);
  const world = worldIdOf(data);
  return world !== null && hasID(team, world);
};
/**
 * Меняет заявку Куратор этого мира (и выше), а автор — только пока она
 * черновик или возвращена на доработку.
 */
export const updateApplications: Access = async ({ req }) => {
  const u = req.user;
  if (!u) return false;
  if (atLeast(u, "lorekeeper")) return true;
  if (!atLeast(u, "gm")) return false;
  const { lead } = await assignments(req);
  const rules: Where[] = [];
  if (lead.length) rules.push({ world: { in: lead } });
  rules.push({
    and: [
      { author: { equals: u.id } },
      {
        or: [
          { submittedAt: { equals: null } },
          { needsChanges: { equals: true } },
        ],
      },
    ],
  });
  return { or: rules };
};
/** Удалить заявку может команда мира, а автор — пока она не на рассмотрении. */
export const deleteApplications: Access = async ({ req }) => {
  const u = req.user;
  if (!u) return false;
  if (atLeast(u, "lorekeeper")) return true;
  if (!atLeast(u, "gm")) return false;
  const { lead } = await assignments(req);
  const rules: Where[] = [
    {
      and: [
        { author: { equals: u.id } },
        {
          or: [
            { submittedAt: { equals: null } },
            { needsChanges: { equals: true } },
          ],
        },
      ],
    },
  ];
  if (lead.length) rules.push({ world: { in: lead } });
  return { or: rules };
};

export const canCreateOpening: Access = async ({ req, data }) => {
  const u = req.user;
  if (!u) return false;
  if (atLeast(u, "admin")) return true;
  if (!atLeast(u, "gm")) return false;
  const { team } = await assignments(req);
  const world = worldIdOf(data);
  return world !== null && hasID(team, world);
};

export const manageOpenings: Access = async ({ req }) => {
  const u = req.user;
  if (!u) return false;
  if (atLeast(u, "admin")) return true;
  const { team } = await assignments(req);
  return team.length ? { world: { in: team } } : false;
};

/** Открытие видят команда мира, Администратор, Хранитель и получатели выдачи. */
export const readOpenings: Access = async ({ req }) => {
  const u = req.user;
  if (!u) return false;
  if (atLeast(u, "admin")) return true;
  const { team } = await assignments(req);
  const rules: Where[] = [];
  if (team.length) rules.push({ world: { in: team } });
  const opened = await openedMaterials(req.payload, u.id, req);
  if (opened.openingIds.length) rules.push({ id: { in: opened.openingIds } });
  if (!rules.length) return false;
  return rules.length === 1 ? rules[0] : { or: rules };
};

/** Выдачу видит сам получатель и команда мира открытия; Администратор и Хранитель — все. */
export const readGrants: Access = async ({ req }) => {
  const u = req.user;
  if (!u) return false;
  if (atLeast(u, "admin")) return true;
  const { team } = await assignments(req);
  const rules: Where[] = [{ user: { equals: u.id } }];
  if (team.length) rules.push({ world: { in: team } });
  return { or: rules };
};

/** Выдать открытие может команда мира открытия, Администратор и Хранитель. */
export const canGrant: Access = async ({ req, data }) => {
  const u = req.user;
  if (!u) return false;
  if (atLeast(u, "admin")) return true;
  const raw = (data as Record<string, unknown> | undefined)?.opening;
  const openingId = Number(
    typeof raw === "object" && raw ? (raw as { id?: unknown }).id : raw,
  );
  if (!Number.isSafeInteger(openingId) || openingId < 1) return false;
  const opening = await req.payload
    .findByID({
      collection: "openings",
      id: openingId,
      overrideAccess: true,
      depth: 0,
      select: { world: true },
    })
    .catch(() => null);
  if (!opening) return false;
  const { team } = await assignments(req);
  return hasID(team, worldIdOf(opening));
};

/** Отозвать выдачу может команда мира открытия и выше. */
export const canEditGrant: Access = async ({ req, id }) => {
  const u = req.user;
  if (!u) return false;
  if (atLeast(u, "admin")) return true;
  const grantId = Number(id);
  if (!Number.isSafeInteger(grantId) || grantId < 1) return false;
  const grant = await req.payload
    .findByID({
      collection: "grants",
      id: grantId,
      overrideAccess: true,
      depth: 0,
      select: { world: true },
    })
    .catch(() => null);
  if (!grant) return false;
  const { team } = await assignments(req);
  return hasID(team, worldIdOf(grant));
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
  // Файл записи, открытой пользователю Открытием, следует за записью.
  const opened = u ? (await openedMaterials(req.payload, u.id, req)).entities : [];
  if (opened.length)
    rules.push({
      and: [
        { entity: { in: opened } },
        { visibility: { not_equals: "owner" } },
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
