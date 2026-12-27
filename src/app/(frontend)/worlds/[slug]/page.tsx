import { atLeast } from '@/access'
import { notFound } from 'next/navigation'
import { RichText } from '@payloadcms/richtext-lexical/react'
import type { World } from '@/payload-types'
import { mediaUrl } from "@/lib/media"
import { entityTypes } from '@/lib/entities'
import { fragmentsSource, openedKeysFor, openedMaterials } from '@/lib/openings'
import { canProposeChange } from '@/lib/proposals'
import { session } from '../../session'
import { WorldDescription } from '../WorldDescription'
import { WorldMeta } from '../WorldMeta'
import { Encyclopedia, encyclopediaSorts, type EncyclopediaSort } from './Encyclopedia'
import { Chronicle } from './Chronicle'
import { Favorites } from './Favorites'
import styles from '../worlds.module.css'

export const metadata = { title: 'Мир архива · Маяк Междумирье' }
export const dynamic = 'force-dynamic'

/** Есть ли в документе видимый текст (пустые абзацы не считаются). */
const filled = (
  data: World['description'],
): data is NonNullable<World['description']> =>
  Boolean(
    data?.root?.children?.some(
      (node) =>
        node.type !== 'paragraph' ||
        (Array.isArray(node.children) && node.children.length > 0),
    ),
  )

function Section({
  title,
  data,
  closed,
}: {
  title: string
  data: World['description']
  closed?: { source?: string | null }
}) {
  if (!filled(data)) return null
  return (
    <section className={styles.panel}>
      <h2>{title}</h2>
      {closed ? (
        <WorldDescription data={data} source={closed.source} />
      ) : (
        <RichText data={data} />
      )}
    </section>
  )
}

export default async function WorldPage({
  params,
  searchParams,
}: {
  params: Promise<{ slug: string }>
  searchParams: Promise<{
    tab?: string
    type?: string
    q?: string
    page?: string
    view?: string
    sort?: string
  }>
}) {
  const { slug } = await params
  const query = await searchParams
  const { payload, user } = await session()
  const {
    docs: [world],
  } = await payload.find({
    collection: 'worlds',
    user,
    overrideAccess: false,
    draft: false,
    where: {
      and: [{ slug: { equals: slug } }, { _status: { equals: 'published' } }],
    },
    depth: 1,
    limit: 1,
    select: {
      name: true,
      summary: true,
      genre: true,
      system: true,
      cover: true,
      worldStatus: true,
      description: true,
      gmNotes: true,
      curatorNotes: true,
      ownerNotes: true,
      closedFragments: true,
    },
  })
  if (!world) notFound()

  // v0.6.16: вкладок три — «Энциклопедия» (с неё открывается мир), «Летопись» и «Избранное».
  // Старые адреса `?tab=overview` и `?tab=search` ведут в энциклопедию.
  const tab =
    query.tab === 'chronicle'
      ? 'chronicle'
      : query.tab === 'favorites'
        ? 'favorites'
        : 'encyclopedia'
  const type =
    tab === 'encyclopedia' && entityTypes.some((item) => item.value === query.type)
      ? query.type!
      : ''
  const q = typeof query.q === 'string' ? query.q.trim().slice(0, 100) : ''
  const page =
    typeof query.page === 'string' && /^[1-9]\d{0,3}$/.test(query.page) ? Number(query.page) : 1
  const view = query.view === 'list' ? 'list' : 'cards'
  const sort: EncyclopediaSort = encyclopediaSorts.some((item) => item.value === query.sort)
    ? (query.sort as EncyclopediaSort)
    : 'name'

  const staff = atLeast(user, 'admin')
  const canPropose = user ? await canProposeChange(payload, user, world.id) : false
  const cover = mediaUrl(world.cover)
  const base = `/worlds/${encodeURIComponent(slug)}`

  // Закрытые фрагменты описания мира: команда мира и допущенные видят все,
  // остальным открываются только фрагменты, выданные Открытием.
  let fragmentSource = world.closedFragments ?? null
  if (!fragmentSource && user) {
    const opened = await openedMaterials(payload, user.id)
    const keys = openedKeysFor(opened, { worldId: world.id })
    if (keys.length) {
      const full = await payload
        .findByID({
          collection: 'worlds',
          id: world.id,
          overrideAccess: true,
          depth: 0,
          select: { closedFragments: true },
        })
        .catch(() => null)
      fragmentSource = fragmentsSource(full?.closedFragments, keys)
    }
  }

  // «Подробнее» под кратким описанием: описание мира и заметки по ролям, без блока
  // «Энциклопедия мира» (он убран в v0.6.16).
  const hasOverview =
    filled(world.description) ||
    (atLeast(user, 'gm') && filled(world.gmNotes)) ||
    (atLeast(user, 'curator') && filled(world.curatorNotes)) ||
    (atLeast(user, 'lorekeeper') && filled(world.ownerNotes))

  return (
    <main className={styles.main}>
      <div className={styles.crumb}>
        <a href="/">Главная</a> / <a href="/worlds">Миры</a> / {world.name}
      </div>
      <section className={styles.worldHero}>
        <div className={cover ? styles.heroText : `${styles.heroText} ${styles.heroSolo}`}>
          <WorldMeta genre={world.genre} system={world.system} />
          <h1>{world.name}</h1>
          <span className={styles.status}>
            {world.worldStatus === 'active' ? 'Активен' : 'В разработке'}
          </span>
          {world.summary && <p>{world.summary}</p>}
          {(canPropose || staff) && (
            <div className={styles.heroActions}>
              {canPropose && (
                <a className={styles.heroBtn} href={`/workspace/create?world=${world.id}`}>
                  ＋ Добавить запись
                </a>
              )}
              {staff && (
                <a className={styles.heroLink} href={'/admin/collections/worlds/' + world.id}>
                  Редактировать мир ↗
                </a>
              )}
            </div>
          )}
        </div>
        {cover && <img src={cover} alt="" />}
        {hasOverview && (
          <details className={styles.more}>
            <summary>Подробнее</summary>
            <div className={styles.moreBody}>
              <Section
                title="Описание мира"
                data={world.description}
                closed={{ source: fragmentSource }}
              />
              {atLeast(user, 'gm') && <Section title="Мастерская" data={world.gmNotes} />}
              {atLeast(user, 'curator') && (
                <Section title="Секретная информация" data={world.curatorNotes} />
              )}
              {atLeast(user, 'lorekeeper') && <Section title="Тайна" data={world.ownerNotes} />}
            </div>
          </details>
        )}
      </section>

      <nav className={styles.tabs} aria-label="Разделы мира">
        <a href={base} aria-current={tab === 'encyclopedia' ? 'page' : undefined}>
          Энциклопедия
        </a>
        <a
          href={base + '?tab=chronicle'}
          aria-current={tab === 'chronicle' ? 'page' : undefined}
        >
          Летопись
        </a>
        <a
          href={base + '?tab=favorites'}
          aria-current={tab === 'favorites' ? 'page' : undefined}
        >
          Избранное
        </a>
      </nav>

      {tab === 'encyclopedia' && (
        <Encyclopedia
          payload={payload}
          user={user}
          worldId={world.id}
          worldSlug={slug}
          query={{ type, q, page, view, sort }}
        />
      )}
      {tab === 'chronicle' && (
        <Chronicle payload={payload} user={user} worldId={world.id} worldSlug={slug} />
      )}
      {tab === 'favorites' && (
        <Favorites payload={payload} user={user} worldId={world.id} worldSlug={slug} />
      )}
    </main>
  )
}
