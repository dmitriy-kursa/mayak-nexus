import type { Payload } from 'payload'
import type { User } from '@/payload-types'
import { atLeast } from '@/access'
import { favoriteEntityIds } from '@/lib/favorites'
import { canProposeIn, proposableWorldIds } from '@/lib/proposals'
import { EntityCard } from './EntityCard'
import { entityCardSelect, fragmentSourcesFor, worldScope } from './shared'
import styles from '../worlds.module.css'

/**
 * v0.6.16 — вкладка «Избранное» страницы мира: личные закладки пользователя на записи
 * этого мира (свои и согласованные гости). У каждого пользователя список свой; гостю
 * показывается приглашение войти.
 */
export async function Favorites({
  payload,
  user,
  worldId,
  worldSlug,
}: {
  payload: Payload
  user: User | null
  worldId: number
  worldSlug: string
}) {
  const base = `/worlds/${encodeURIComponent(worldSlug)}`
  if (!user) {
    return (
      <div className={styles.encyclopedia}>
        <p className={styles.empty}>
          Избранные записи видны после входа в учётную запись.{' '}
          <a href={`/login?next=${encodeURIComponent(`${base}?tab=favorites`)}`}>
            Войти
          </a>
        </p>
      </div>
    )
  }

  const ids = await favoriteEntityIds(payload, user.id)
  if (!ids.length) {
    return (
      <div className={styles.encyclopedia}>
        <p className={styles.empty}>
          В избранном пока пусто. Нажмите «☆ В избранное» на карточке записи в
          энциклопедии — она появится здесь.
        </p>
      </div>
    )
  }

  const inWorld = await worldScope(payload, worldId)
  const result = await payload.find({
    collection: 'entities',
    user,
    overrideAccess: false,
    draft: false,
    depth: 1,
    pagination: false,
    limit: 0,
    where: {
      and: [
        { id: { in: ids } },
        inWorld,
        { stage: { equals: 'canon' } },
        { _status: { equals: 'published' } },
        { proposalFor: { equals: null } },
      ],
    },
    select: entityCardSelect,
  })
  const byId = new Map<number, any>(result.docs.map((doc: any) => [Number(doc.id), doc]))
  // Порядок избранного: свежие закладки сверху.
  const docs = ids
    .map((id) => byId.get(id))
    .filter((doc): doc is any => Boolean(doc))

  if (!docs.length) {
    return (
      <div className={styles.encyclopedia}>
        <p className={styles.empty}>
          В избранном нет записей этого мира. Записи из других миров видны в
          энциклопедии своего мира.
        </p>
      </div>
    )
  }

  const sources = await fragmentSourcesFor(payload, user, docs)
  const admin = atLeast(user, 'admin')
  const proposable = await proposableWorldIds(payload, user)

  return (
    <div className={styles.encyclopedia}>
      <p className={styles.result}>Избранные записи этого мира · {docs.length}</p>
      <div className={styles.cards}>
        {docs.map((entity) => {
          const home =
            typeof entity.world === 'object' && entity.world ? entity.world : null
          const guest = !!home && Number(home.id) !== worldId
          const canEdit = !guest && canProposeIn(proposable, worldId)
          return (
            <EntityCard
              key={entity.id}
              entity={entity}
              worldId={worldId}
              base={base}
              view="cards"
              favorite
              fragmentSource={sources.get(Number(entity.id)) ?? null}
              editHref={canEdit ? `/workspace/create?edit=${entity.id}` : ''}
              editLabel={admin ? 'Редактировать' : 'Предложить изменение'}
              signedIn
            />
          )
        })}
      </div>
      <p className={styles.note}>
        Избранное личное: закладки видит только их владелец. Повторное нажатие
        «★ В избранном» убирает запись из списка.
      </p>
    </div>
  )
}
