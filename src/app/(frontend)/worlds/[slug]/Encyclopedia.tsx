import type { Payload } from 'payload'
import type { User } from '@/payload-types'
import { atLeast } from '@/access'
import { entityType, entityTypes } from '@/lib/entities'
import { favoriteIdsFor } from '@/lib/favorites'
import { canProposeIn, proposableWorldIds } from '@/lib/proposals'
import { EntityCard, type CardView } from './EntityCard'
import { SortSelect } from './SortSelect'
import { entityCardSelect, fragmentSourcesFor, worldScope } from './shared'
import styles from '../worlds.module.css'

/** Сортировки энциклопедии (v0.6.16). Значение — ключ в адресе страницы. */
export const encyclopediaSorts = [
  { value: 'name', label: 'По алфавиту' },
  { value: 'date', label: 'По мировой дате' },
  { value: 'updated', label: 'По дате изменения' },
  { value: 'created', label: 'По дате создания' },
  { value: 'type', label: 'По типу' },
] as const
export type EncyclopediaSort = (typeof encyclopediaSorts)[number]['value']

/** Сортировка запроса в базу по ключу из адреса. */
const sortOf = (sort: EncyclopediaSort): string[] => {
  switch (sort) {
    case 'date':
      return ['inWorldOrder', 'name', 'id']
    case 'updated':
      return ['-updatedAt', '-id']
    case 'created':
      return ['-createdAt', '-id']
    case 'type':
      return ['type', 'name', 'id']
    default:
      return ['name', 'id']
  }
}

export type EncyclopediaQuery = {
  type: string
  q: string
  page: number
  view: CardView
  sort: EncyclopediaSort
}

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
  query: EncyclopediaQuery
}) {
  const { type, q, page, view, sort } = query
  // Свои записи и согласованные гости из других миров (v0.6.1).
  const inWorld = await worldScope(payload, worldId)
  const conditions = [
    { stage: { equals: 'canon' } },
    inWorld,
    { _status: { equals: 'published' } },
    { proposalFor: { equals: null } },
  ] as any[]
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
    sort: sortOf(sort),
    select: entityCardSelect,
  })

  // Закрытые фрагменты открываются по тем же правилам, что на странице записи.
  const sources = await fragmentSourcesFor(payload, user, result.docs as any[])
  const sourceFor = (doc: any): string | null => sources.get(Number(doc.id)) ?? null

  // Звёздочки избранного и кнопки правки — только вошедшим.
  const favIds = user
    ? await favoriteIdsFor(payload, user.id, result.docs.map((doc) => Number(doc.id)))
    : new Set<number>()
  const admin = atLeast(user, 'admin')
  const proposable = await proposableWorldIds(payload, user)

  const base = `/worlds/${encodeURIComponent(worldSlug)}`
  const link = (changes: Record<string, string | number> = {}) => {
    const params = new URLSearchParams({ tab: 'encyclopedia' })
    if (type) params.set('type', type)
    if (q) params.set('q', q)
    if (page > 1) params.set('page', String(page))
    if (view !== 'cards') params.set('view', view)
    if (sort !== 'name') params.set('sort', sort)
    for (const [key, value] of Object.entries(changes)) {
      if (value === '' || value === 0 || (key === 'view' && value === 'cards') || (key === 'sort' && value === 'name')) params.delete(key)
      else params.set(key, String(value))
    }
    const text = params.toString()
    return text ? `${base}?${text}` : base
  }

  return (
    <div className={styles.encyclopedia}>
      <div className={styles.typeBar} role="group" aria-label="Тип записи">
        <a href={link({ type: '', page: 1 })} aria-current={!type ? 'true' : undefined}>
          Все
        </a>
        {entityTypes.map((item) => (
          <a
            key={item.value}
            href={link({ type: item.value, page: 1 })}
            aria-current={type === item.value ? 'true' : undefined}
          >
            {item.label}
          </a>
        ))}
      </div>

      <form className={styles.toolbar} action={base} method="get" role="search">
        <input type="hidden" name="tab" value="encyclopedia" />
        {type && <input type="hidden" name="type" value={type} />}
        {view !== 'cards' && <input type="hidden" name="view" value={view} />}
        <input
          type="search"
          name="q"
          defaultValue={q}
          maxLength={100}
          aria-label="Поиск по энциклопедии мира"
          placeholder="Название или краткое описание записи"
        />
        <SortSelect value={sort} options={encyclopediaSorts} />
        <button className={styles.apply}>Найти</button>
        {(q || type || sort !== 'name' || view !== 'cards') && (
          <a className={styles.reset} href={base + '?tab=encyclopedia'}>
            Сбросить
          </a>
        )}
      </form>

      <div className={styles.viewBar} role="group" aria-label="Вид списка записей">
        <span className={styles.viewLabel}>Вид</span>
        <a
          href={link({ view: 'cards' })}
          aria-current={view === 'cards' ? 'true' : undefined}
        >
          Карточками
        </a>
        <a
          href={link({ view: 'list' })}
          aria-current={view === 'list' ? 'true' : undefined}
        >
          Списком
        </a>
      </div>

      {result.totalDocs > 0 && (
        <p className={styles.result}>
          {type ? entityType(type)?.label ?? 'Записи' : 'Записи мира'} · найдено: {result.totalDocs}
        </p>
      )}

      <div className={view === 'list' ? styles.rows : styles.cards}>
        {result.docs.map((doc) => {
          const entity: any = doc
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
              view={view}
              favorite={favIds.has(Number(entity.id))}
              fragmentSource={sourceFor(entity)}
              editHref={canEdit ? `/workspace/create?edit=${entity.id}` : ''}
              editLabel={admin ? 'Редактировать' : 'Предложить изменение'}
              signedIn={Boolean(user)}
            />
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
