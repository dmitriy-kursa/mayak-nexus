import type { Access, FieldAccess, PayloadRequest, Where } from 'payload'

export type Role = 'initiate' | 'gm' | 'curator' | 'admin' | 'lorekeeper'
export type Stage = 'draft' | 'approved' | 'canon'
export type Visibility = 'public' | 'closed' | 'gm' | 'secret' | 'owner'

/** Вес роли. Гость — 0, аккаунта нет. */
const RANK: Record<Role, number> = {
  initiate: 1,
  gm: 2,
  curator: 3,
  admin: 4,
  lorekeeper: 5,
}

const rank = (user: any): number => (user?.role ? RANK[user.role as Role] ?? 0 : 0)

export const atLeast = (user: any, role: Role): boolean => rank(user) >= RANK[role]

// ---------- Базовые проверки ----------

export const isLoggedIn: Access = ({ req: { user } }) => Boolean(user)

/** Мастер и выше. */
export const isStaff: Access = ({ req: { user } }) => atLeast(user, 'gm')

/** Куратор и выше. */
export const isCurator: Access = ({ req: { user } }) => atLeast(user, 'curator')

/** Админ и выше. */
export const isAdmin: Access = ({ req: { user } }) => atLeast(user, 'admin')

/** Только Хранитель. */
export const isOwner: Access = ({ req: { user } }) => atLeast(user, 'lorekeeper')

/**
 * Доступ в админ-панель.
 * Строго boolean — тип Access допускает ещё и Where.
 */
export const isAdminPanel = ({ req: { user } }: { req: { user?: unknown } }): boolean =>
  atLeast(user, 'admin')

// ---------- Миры: кем управляется и куда выдан допуск ----------

/**
 * ID миров по полю-связи с пользователем.
 * Кешируется на время запроса — иначе на каждый документ списка
 * уходил бы отдельный SQL.
 */
const idsByField = async (
  req: PayloadRequest,
  field: 'curators' | 'closedAccess',
  userId: string | number,
): Promise<(string | number)[]> => {
  const ctx = req as any
  if (!(ctx.__worldCache instanceof Map)) ctx.__worldCache = new Map()

  const key = `${field}:${userId}`
  const cache: Map<string, (string | number)[]> = ctx.__worldCache
  if (cache.has(key)) return cache.get(key)!

  const res = await req.payload.find({
    collection: 'worlds',
    where: { [field]: { in: [userId] } } as Where,
    depth: 0,
    limit: 500,
    pagination: false,
  })

  const ids = res.docs.map((d: any) => d.id)
  cache.set(key, ids)
  return ids
}

/** Миры, где пользователь — куратор. */
export const curatedWorldIds = (req: PayloadRequest, userId: string | number) =>
  idsByField(req, 'curators', userId)

/** Миры, где пользователю выдан допуск к закрытому слою. */
export const grantedWorldIds = (req: PayloadRequest, userId: string | number) =>
  idsByField(req, 'closedAccess', userId)

/** ID мира из документа — поле может прийти и объектом, и числом. */
export const worldIdOf = (doc: any): string | number | null => {
  const w = doc?.world
  if (!w) return null
  return typeof w === 'object' ? w.id : w
}

// ---------- Чтение записей со стадией и видимостью ----------

/**
 * Кто что видит в коллекциях с полями stage и visibility.
 *
 *  canon    + public — все
 *  canon    + closed — посвящённые с допуском к этому миру; мастер и выше — везде
 *  canon    + gm     — мастер и выше, независимо от мира
 *  canon    + secret — куратор этого мира; админ и Хранитель — везде
 *  canon    + owner  — только Хранитель
 *
 *  draft    — автор, куратор своего мира, админ, Хранитель
 *  approved — автор, админ, Хранитель. Куратор уже не видит.
 */
export const readStaged: Access = async ({ req }) => {
  const user = req.user

  // Админ и Хранитель видят всё.
  if (atLeast(user, 'admin')) return true

  const clauses: Where[] = [
    { and: [{ stage: { equals: 'canon' } }, { visibility: { equals: 'public' } }] },
  ]

  if (!user) return { or: clauses }

  // Закрытый слой.
  if (atLeast(user, 'gm')) {
    clauses.push({ and: [{ stage: { equals: 'canon' } }, { visibility: { equals: 'closed' } }] })
  } else {
    const granted = await grantedWorldIds(req, user.id)
    if (granted.length) {
      clauses.push({
        and: [
          { stage: { equals: 'canon' } },
          { visibility: { equals: 'closed' } },
          { world: { in: granted } },
        ],
      })
    }
  }

  // Мастерский слой — мастерам и выше, вне зависимости от мира.
  if (atLeast(user, 'gm')) {
    clauses.push({ and: [{ stage: { equals: 'canon' } }, { visibility: { equals: 'gm' } }] })
  }

  const mine = atLeast(user, 'curator') ? await curatedWorldIds(req, user.id) : []

  // Секретный слой — куратору только в своих мирах.
  if (mine.length) {
    clauses.push({
      and: [
        { stage: { equals: 'canon' } },
        { visibility: { equals: 'secret' } },
        { world: { in: mine } },
      ],
    })
  }

  // Собственная заявка — на любой стадии.
  clauses.push({
    and: [{ stage: { in: ['draft', 'approved'] } }, { author: { equals: user.id } }],
  })

  // Очередь куратора: только черновики своих миров.
  // Одобренные он уже не видит — они ушли админам и Хранителю.
  if (mine.length) {
    clauses.push({
      and: [{ stage: { equals: 'draft' } }, { world: { in: mine } }],
    })
  }

  return { or: clauses }
}

/** Кто может менять запись: автор — свою заявку, куратор — свой мир, админ и выше — всё. */
export const canEditStaged: Access = async ({ req }) => {
  const user = req.user
  if (atLeast(user, 'admin')) return true
  if (!user) return false

  const clauses: Where[] = [
    { and: [{ stage: { in: ['draft', 'approved'] } }, { author: { equals: user.id } }] },
  ]

  if (atLeast(user, 'curator')) {
    const mine = await curatedWorldIds(req, user.id)
    if (mine.length) clauses.push({ world: { in: mine } })
  }

  return { or: clauses }
}

/** Правка самого мира: куратор — только своего. */
export const canEditWorld: Access = async ({ req, id }) => {
  const user = req.user
  if (atLeast(user, 'admin')) return true
  if (!atLeast(user, 'curator')) return false
  if (!id) return true

  const mine = await curatedWorldIds(req, (user as any).id)
  return mine.some((x) => String(x) === String(id))
}

// ---------- Слои внутри записи ----------

/** Мастерская — мастер и выше. */
export const gmField: FieldAccess = ({ req: { user } }) => atLeast(user, 'gm')

/** Секретная — только в своём мире; админ и Хранитель — везде. */
export const curatorField: FieldAccess = async ({ req, doc }) => {
  if (atLeast(req.user, 'admin')) return true
  if (!atLeast(req.user, 'curator')) return false

  const worldId = worldIdOf(doc)
  if (!worldId) return false

  const mine = await curatedWorldIds(req, (req.user as any).id)
  return mine.some((id) => String(id) === String(worldId))
}

/** То же, но для коллекции Worlds — документ сам является миром. */
export const curatorSelfField: FieldAccess = async ({ req, doc }) => {
  if (atLeast(req.user, 'admin')) return true
  if (!atLeast(req.user, 'curator')) return false

  const selfId = (doc as any)?.id
  if (!selfId) return false

  const mine = await curatedWorldIds(req, (req.user as any).id)
  return mine.some((id) => String(id) === String(selfId))
}

/** Тайна — только Хранитель. */
export const ownerField: FieldAccess = ({ req: { user } }) => atLeast(user, 'lorekeeper')