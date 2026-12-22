import type { Payload } from 'payload'
import type { User } from '@/payload-types'
import { entityType, entityTypes, stageLabels, visibilityLabels } from '@/lib/entities'
import { agreedEntityIds, guestTypes } from '@/lib/approvals'
import { mediaAlt, mediaUrl } from '@/lib/media'
import styles from '../worlds.module.css'

type Query = { type: string; q: string; page: number }

export async function Encyclopedia({
  payload,
  user,
  worldId,
  worldSlug,
  query,
}: {
  payload: Payload
  user: User | null
  worldId: number
  worldSlug: string
  query: Query
}) {
  const { type, q, page } = query
  // v0.6.1 — межмировые персонажи и артефакты: записи, которые этот мир согласовал,
  // показываются в его энциклопедии как гости из другого мира.
  const guests = await agreedEntityIds(payload, worldId)
  const inWorld: any = guests.length
    ? {
        or: [
          { world: { equals: worldId } },
          { and: [{ id: { in: guests } }, { type: { in: guestTypes } }] },
        ],
      }
    : { world: { equals: worldId } }
  const conditions = [{ stage: { equals: 'canon' } }, inWorld, { _status: { equals: 'published' } }, { proposalFor: { equals: null } }] as any[]
  if (type) conditions.push({ type: { equals: type } })
  if (q) conditions.push({ or: [{ name: { contains: q } }, { summary: { contains: q } }] })

  const result = await payload.find({
    collection: 'entities',
    user: user ?? undefined,
    overrideAccess: false,
    draft: false,
    where: { and: conditions },
    depth: 1,
    limit: 12,
    page,
    sort: 'name',
    select: {
      name: true,
      slug: true,
      type: true,
      stage: true,
      visibility: true,
      code: true,
      summary: true,
      image: true,
      world: true,
    },
  })

  const base = `/worlds/${encodeURIComponent(worldSlug)}`
  const link = (changes: Record<string, string | number> = {}) => {
    const params = new URLSearchParams({ tab: 'encyclopedia' })
    if (type) params.set('type', type)
    if (q) params.set('q', q)
    if (page > 1) params.set('page', String(page))
    for (const [key, value] of Object.entries(changes)) {
      if (value === '' || value === 0) params.delete(key)
      else params.set(key, String(value))
    }
    return `${base}?${params}`
  }

  return (
    <div className={styles.encyclopedia}>
      <form className={styles.wideSearch} action={base} method="get" role="search">
        <input type="hidden" name="tab" value="encyclopedia" />
        {type && <input type="hidden" name="type" value={type} />}
        <input
          type="search"
          name="q"
          defaultValue={q}
          maxLength={100}
          aria-label="Поиск по энциклопедии мира"
          placeholder="Название или краткое описание записи"
        />
        <button className={styles.apply}>Найти</button>
        {(q || type) && (
          <a className={styles.reset} href={base + '?tab=encyclopedia'}>
            Сбросить
          </a>
        )}
      </form>

      {result.totalDocs > 0 && (
        <p className={styles.result}>
          {type ? entityType(type)?.label ?? 'Записи' : 'Записи мира'} · найдено: {result.totalDocs}
        </p>
      )}

      <div className={styles.cards}>
        {result.docs.map((entity) => {
          const typeInfo = entityType(entity.type)
          const image = mediaUrl(entity.image)
          const home =
            typeof entity.world === 'object' && entity.world
              ? (entity.world as { id: number; name?: string | null; slug?: string | null })
              : null
          const guest = !!home && home.id !== worldId
          const href = entity.slug ? `${base}/${encodeURIComponent(entity.slug)}` : null
          return (
            <article className={styles.card} key={entity.id}>
              <div className={styles.cover}>
                {image ? <img src={image} alt={mediaAlt(entity.image)} loading="lazy" /> : <span className={styles.coverGlyph} aria-hidden="true">{typeInfo?.glyph}</span>}
              </div>
              <div className={styles.cardBody}>
                <div className={styles.entityMeta}>
                  <span aria-hidden="true">{typeInfo?.glyph}</span>
                  {typeInfo?.singular ?? 'Запись'}
                  {entity.code && <span className={styles.code}>{entity.code}</span>}
                </div>
                <h2>{href ? <a href={href}>{entity.name}</a> : entity.name}</h2>
                {entity.summary && <p>{entity.summary}</p>}
                <div className={styles.cardBadges}>
                  {entity.stage && (
                    <span className={styles.stage} data-stage={entity.stage}>
                      {stageLabels[entity.stage]}
                    </span>
                  )}
                  {entity.visibility && (
                    <span
                      className={styles.access}
                      data-access={entity.visibility}
                    >
                      {visibilityLabels[entity.visibility]}
                    </span>
                  )}
                  {guest && home && (
                    <a
                      className={styles.guest}
                      href={`/worlds/${encodeURIComponent(home.slug ?? '')}`}
                    >
                      Из мира {home.name}
                    </a>
                  )}
                </div>
              </div>
            </article>
          )
        })}
      </div>

      {!result.docs.length && (
        <p className={styles.empty}>
          {q || type
            ? 'По этим условиям записей не найдено.'
            : 'В энциклопедии этого мира пока нет доступных вам записей.'}
          {page > 1 && <> <a href={link({ page: 1 })}>К первой странице</a></>}
        </p>
      )}

      {result.totalPages > 1 && (
        <nav className={styles.pages} aria-label="Страницы энциклопедии">
          {result.hasPrevPage && <a href={link({ page: page - 1 })}>← Назад</a>}
          <span>
            {page} / {result.totalPages}
          </span>
          {result.hasNextPage && <a href={link({ page: page + 1 })}>Далее →</a>}
        </nav>
      )}

      <p className={styles.note}>
        Записи с закрытым доступом видны только тем, кому они разрешены. Межмировые персонажи и артефакты, согласованные этим миром, показаны с пометкой «Из мира»: их родной мир другой. Отсутствие записи не означает, что её нет в архиве.
      </p>
    </div>
  )
}
