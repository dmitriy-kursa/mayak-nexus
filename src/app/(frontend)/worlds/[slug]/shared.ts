import type { Payload } from 'payload'
import type { User } from '@/payload-types'
import { agreedEntityIds, guestTypes } from '@/lib/approvals'
import { fragmentsSource, openedKeysFor, openedMaterials } from '@/lib/openings'

/**
 * v0.6.16 — общее для энциклопедии и вкладки «Избранное»: какие записи относятся к миру
 * (свои и согласованные гости), какие поля нужны карточке и как открыть закрытые фрагменты.
 */

/** Поля записи, которые нужны карточке энциклопедии. */
export const entityCardSelect = {
  name: true,
  slug: true,
  type: true,
  stage: true,
  visibility: true,
  code: true,
  summary: true,
  body: true,
  closedFragments: true,
  image: true,
  world: true,
  inWorldDate: true,
  era: true,
  inWorldOrder: true,
  gameDate: true,
  updatedAt: true,
  createdAt: true,
} as const

/**
 * Условие «записи этого мира»: свои записи плюс межмировые персонажи и артефакты,
 * которые мир согласовал (v0.6.1) — они показываются как гости из другого мира.
 */
export async function worldScope(payload: Payload, worldId: number): Promise<any> {
  const guests = await agreedEntityIds(payload, worldId)
  return guests.length
    ? {
        or: [
          { world: { equals: worldId } },
          { and: [{ id: { in: guests } }, { type: { in: guestTypes } }] },
        ],
      }
    : { world: { equals: worldId } }
}

/**
 * Источник закрытых фрагментов для каждой записи — по тем же правилам, что на странице записи:
 * команда мира получает их вместе с записью (`closedFragments`), остальным открываются только
 * ключи, выданные Открытиями. Возвращает карту «id записи → источник».
 */
export async function fragmentSourcesFor(
  payload: Payload,
  user: User | null,
  docs: any[],
): Promise<Map<number, string | null>> {
  const sources = new Map<number, string | null>()
  for (const doc of docs) {
    if (doc.closedFragments) sources.set(Number(doc.id), doc.closedFragments)
  }
  if (!user) return sources
  const opened = await openedMaterials(payload, user.id)
  if (!opened.fragments.length) return sources
  const keysByEntity = new Map<number, string[]>()
  for (const doc of docs) {
    if (doc.closedFragments) continue
    const keys = openedKeysFor(opened, { entityId: Number(doc.id) })
    if (keys.length) keysByEntity.set(Number(doc.id), keys)
  }
  if (!keysByEntity.size) return sources
  const full = await payload.find({
    collection: 'entities',
    overrideAccess: true,
    draft: false,
    depth: 0,
    pagination: false,
    limit: 0,
    where: { id: { in: [...keysByEntity.keys()] } },
    select: { closedFragments: true },
  })
  const fullById = new Map<number, string | null>()
  for (const doc of full.docs as any[]) {
    fullById.set(Number(doc.id), doc.closedFragments ?? null)
  }
  for (const [id, keys] of keysByEntity) {
    sources.set(id, fragmentsSource(fullById.get(id), keys))
  }
  return sources
}
