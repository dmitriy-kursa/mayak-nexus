import type { Payload } from 'payload'
import type { User } from '@/payload-types'
import { visibilityLabels } from '@/lib/entities'
import { chronicleEmpty, chronicleHint, chronicleSelect, formatGameDate, orderChronicle } from '@/lib/chronicle'
import styles from '../worlds.module.css'

/**
 * Летопись мира: канонические события по местному календарю.
 * Права на каждое событие проверяет Payload (overrideAccess: false) — закрытые
 * записи не показываются вовсе, пока не выдано соответствующее Открытие.
 */
export async function Chronicle({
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
  const result = await payload.find({
    collection: 'entities',
    user: user ?? undefined,
    overrideAccess: false,
    draft: false,
    depth: 0,
    pagination: false,
    limit: 0,
    where: {
      and: [
        { world: { equals: worldId } },
        { type: { equals: 'event' } },
        { stage: { equals: 'canon' } },
        { _status: { equals: 'published' } },
        { proposalFor: { equals: null } },
        { inChronicle: { equals: true } },
      ],
    },
    select: chronicleSelect,
  })

  const events = orderChronicle(result.docs)
  const base = `/worlds/${encodeURIComponent(worldSlug)}`

  return (
    <div className={styles.chronicle}>
      <p className={styles.chronicleLead}>{chronicleHint}</p>

      {events.length === 0 ? (
        <p className={styles.empty}>{chronicleEmpty}</p>
      ) : (
        <ol className={styles.timeline}>
          {events.map((event) => {
            const played = formatGameDate(event.gameDate)
            const href = event.slug
              ? `${base}/${encodeURIComponent(event.slug)}`
              : null
            return (
              <li className={styles.entry} key={event.id}>
                <div className={styles.entryDate}>
                  <span>{event.inWorldDate || 'Дата не указана'}</span>
                  {event.era && <small>{event.era}</small>}
                </div>
                <div className={styles.entryBody}>
                  {event.code && <span className={styles.code}>{event.code}</span>}
                  <h2>{href ? <a href={href}>{event.name}</a> : event.name}</h2>
                  {event.summary && <p>{event.summary}</p>}
                  <div className={styles.entryMeta}>
                    {played ? <span>Игра: {played}</span> : <span>Дата игры не указана</span>}
                    {event.visibility && (
                      <span className={styles.access} data-access={event.visibility}>
                        {visibilityLabels[event.visibility]}
                      </span>
                    )}
                  </div>
                </div>
              </li>
            )
          })}
        </ol>
      )}
    </div>
  )
}
