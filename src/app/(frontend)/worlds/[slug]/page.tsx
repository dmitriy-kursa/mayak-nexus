import { atLeast } from '@/access'
import { notFound } from 'next/navigation'
import { RichText } from '@payloadcms/richtext-lexical/react'
import type { World } from '@/payload-types'
import { mediaUrl } from "@/lib/media"
import { entityTypes } from '@/lib/entities'
import { fragmentsSource, openedKeysFor, openedMaterials } from '@/lib/openings'
import { session } from '../../session'
import { WorldDescription } from '../WorldDescription'
import { Encyclopedia } from './Encyclopedia'
import { Chronicle } from './Chronicle'
import { SearchPanel } from '../../search/SearchPanel'
import { searchRecords } from '@/lib/search'
import styles from '../worlds.module.css'

export const metadata = { title: 'Мир архива · Маяк Междумирья' }
export const dynamic = 'force-dynamic'

function Section({
  title,
  data,
  closed,
}: {
  title: string
  data: World['description']
  closed?: { source?: string | null }
}) {
  if (
    !data?.root?.children?.some(
      (node) =>
        node.type !== 'paragraph' ||
        (Array.isArray(node.children) && node.children.length > 0),
    )
  )
    return null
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
  searchParams: Promise<{ tab?: string; type?: string; q?: string; page?: string; scope?: string }>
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

  const tab =
    query.tab === 'encyclopedia'
      ? 'encyclopedia'
      : query.tab === 'search'
        ? 'search'
        : query.tab === 'chronicle'
          ? 'chronicle'
          : 'overview'
  const type =
    (tab === 'encyclopedia' || tab === 'search') &&
    entityTypes.some((item) => item.value === query.type)
      ? query.type!
      : ''
  // FIND-01: по умолчанию поиск идёт по этому миру, «all» — по всем доступным мирам.
  const scope = query.scope === 'all' ? 'all' : 'world'
  const q = typeof query.q === 'string' ? query.q.trim().slice(0, 100) : ''
  const page =
    typeof query.page === 'string' && /^[1-9]\d{0,3}$/.test(query.page) ? Number(query.page) : 1

  // Пустой раздел не показываем: вкладка «Летопись» появляется, когда в мире есть
  // хотя бы одно доступное событие летописи.
  const showChronicle =
    tab === 'chronicle' ||
    (
      await payload.count({
        collection: 'entities',
        user: user ?? undefined,
        overrideAccess: false,
        where: {
          and: [
            { world: { equals: world.id } },
            { type: { equals: 'event' } },
            { stage: { equals: 'canon' } },
            { _status: { equals: 'published' } },
            { proposalFor: { equals: null } },
            { inChronicle: { equals: true } },
          ],
        },
      })
    ).totalDocs > 0

  const staff = atLeast(user, 'admin')
  const cover = mediaUrl(world.cover)
  const base = `/worlds/${encodeURIComponent(slug)}`

  const searchResult =
    tab === 'search'
      ? await searchRecords(payload, user, {
          q,
          scope,
          worldSlug: slug,
          type,
          page,
        })
      : null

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

  return (
    <main className={styles.main}>
      <div className={styles.crumb}>
        <a href="/">Главная</a> / <a href="/worlds">Миры</a> / {world.name}
      </div>
      <section className={styles.worldHero}>
        <div>
          <small>{[world.genre, world.system].filter(Boolean).join(' · ')}</small>
          <h1>{world.name}</h1>
          <span className={styles.status}>
            {world.worldStatus === 'active' ? 'Активен' : 'В разработке'}
          </span>
          {world.summary && <p>{world.summary}</p>}
          {staff && (
            <p>
              <a href={'/admin/collections/worlds/' + world.id}>Редактировать мир ↗</a>
            </p>
          )}
        </div>
        {cover && <img src={cover} alt="" />}
      </section>

      <nav className={styles.tabs} aria-label="Разделы мира">
        <a href={base} aria-current={tab === 'overview' ? 'page' : undefined}>
          Обзор
        </a>
        <a
          href={base + '?tab=encyclopedia'}
          aria-current={tab === 'encyclopedia' && !type ? 'page' : undefined}
        >
          Энциклопедия
        </a>
        <a
          href={base + '?tab=search'}
          aria-current={tab === 'search' ? 'page' : undefined}
        >
          Поиск
        </a>
        {entityTypes.map((item) => (
          <a
            key={item.value}
            href={`${base}?tab=encyclopedia&type=${item.value}`}
            aria-current={
              tab === 'encyclopedia' && type === item.value ? 'page' : undefined
            }
          >
            {item.label}
          </a>
        ))}
        {showChronicle && (
          <a
            href={base + '?tab=chronicle'}
            aria-current={tab === 'chronicle' ? 'page' : undefined}
          >
            Летопись
          </a>
        )}
      </nav>

      {tab === 'overview' ? (
        <div className={styles.sections}>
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
          <section className={styles.cta}>
            <small>Энциклопедия мира</small>
            <h2>Записи, из которых собран этот мир</h2>
            <p>
              Персонажи, локации, события, артефакты и фракции. Доступ к каждой записи
              определяется её стадией и уровнем доступа.
            </p>
            <a className={styles.apply} href={base + '?tab=encyclopedia'}>
              Открыть энциклопедию ↗
            </a>
          </section>
        </div>
      ) : tab === 'encyclopedia' ? (
        <Encyclopedia
          payload={payload}
          user={user}
          worldId={world.id}
          worldSlug={slug}
          query={{ type, q, page }}
        />
      ) : tab === 'search' && searchResult ? (
        <SearchPanel
          result={searchResult}
          action={base}
          hidden={{ tab: 'search' }}
          world={{ slug, name: world.name }}
        />
      ) : (
        <Chronicle
          payload={payload}
          user={user}
          worldId={world.id}
          worldSlug={slug}
        />
      )}
    </main>
  )
}
