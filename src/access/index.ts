import type { Access, FieldAccess, Where } from 'payload'

export type Role = 'player' | 'gm' | 'lorekeeper' | 'admin'

/** Весь персонал вики — те, кому доступен слой мастера. */
const STAFF: Role[] = ['gm', 'lorekeeper', 'admin']
/** Владелец проекта — те, кому доступен закрытый слой. */
const OWNERS: Role[] = ['lorekeeper', 'admin']

const hasRole = (user: any, roles: Role[]): boolean =>
  Boolean(user && roles.includes(user?.role as Role))

export const isLoggedIn: Access = ({ req: { user } }) => Boolean(user)

export const isStaff: Access = ({ req: { user } }) => hasRole(user, STAFF)

export const isOwner: Access = ({ req: { user } }) => hasRole(user, OWNERS)

export const isAdmin: Access = ({ req: { user } }) => hasRole(user, ['admin'])

/** Чтение поля: доступно мастерам и выше. */
export const staffField: FieldAccess = ({ req: { user } }) => hasRole(user, STAFF)

/** Чтение поля: доступно только владельцу проекта. */
export const ownerField: FieldAccess = ({ req: { user } }) => hasRole(user, OWNERS)

/**
 * Доступ в саму админ-панель.
 * Возвращает строго boolean — тип Access здесь не подходит,
 * потому что допускает ещё и объект-условие Where.
 */
export const isAdminPanel = ({ req: { user } }: { req: { user?: unknown } }): boolean =>
  hasRole(user, OWNERS)

const PUBLISHED_AND_PUBLIC = {
  and: [
    { _status: { equals: 'published' } },
    { visibility: { equals: 'public' } },
  ],
} as Where

/**
 * Чтение сущности.
 * Аноним видит только опубликованное и публичное.
 * Авторизованный видит всё, а отдельные секретные поля
 * отсекаются на уровне поля (secretGm / secretOwner).
 */
export const readPublishedOrLoggedIn: Access = ({ req: { user } }) => {
  if (user) return true
  return PUBLISHED_AND_PUBLIC
}