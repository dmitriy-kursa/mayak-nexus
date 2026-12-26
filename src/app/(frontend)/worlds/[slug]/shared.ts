import type { Payload } from 'payload'
import type { User } from '@/payload-types'
import { agreedEntityIds, guestTypes } from '@/lib/approvals'

/**
 * v0.6.16 — общее для энциклопедии и вкладки «Избранное»: какие записи относятся к миру
 * (свои и согласованные гости) и какие поля нужны карточке.
 * v0.6.17 — подгрузка тел записей и закрытых фрагментов для списков убрана вместе с «Полным текстом».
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
