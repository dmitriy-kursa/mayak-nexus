import type { Entity } from '@/payload-types'
import {
  entityDefaultCover,
  entityType,
  stageLabels,
  visibilityLabels,
} from '@/lib/entities'
import { mediaAlt, mediaUrl } from '@/lib/media'
import { CoverImage } from './CoverImage'
import { FavoriteButton } from './FavoriteButton'
import styles from '../worlds.module.css'

/**
 * v0.6.16 — карточка записи мира для энциклопедии и вкладки «Избранное».
 *
 * Одна разметка на два вида: `cards` — плитка с обложкой, `list` — строка списка.
 * v0.6.17: панель «Полный текст» убрана — карточка показывает краткое описание,
 * полный текст открывается на странице записи.
 * Внизу — звёздочка «В избранное» (любому вошедшему) и кнопка правки для Мастера и выше.
 */
export type CardEntity = {
  id: number
  name: string
  slug?: string | null
  type?: string | null
  stage?: string | null
  visibility?: string | null
  code?: string | null
  summary?: string | null
  image?: Entity['image']
  world?: unknown
  updatedAt?: string | null
  createdAt?: string | null
  inWorldDate?: string | null
  era?: string | null
  inWorldOrder?: number | null
  gameDate?: string | null
}

export type CardView = 'cards' | 'list'

export function EntityCard({
  entity,
  worldId,
  base,
  view = 'cards',
  favorite = false,
  editHref = '',
  editLabel = '',
  signedIn = false,
}: {
  entity: CardEntity
  /** Мир, в котором открыта страница: по нему определяются гости из других миров. */
  worldId: number
  /** Адрес страницы мира: /worlds/<slug>. */
  base: string
  view?: CardView
  favorite?: boolean
  /** Кнопка правки; пустая строка — кнопки нет. */
  editHref?: string
  editLabel?: string
  signedIn?: boolean
}) {
  const typeInfo = entityType(entity.type)
  const image = mediaUrl(entity.image)
  // v0.6.29 — своей картинки нет: подставляем нейтральную картинку типа записи.
  const coverSrc = image ?? entityDefaultCover(entity.type)
  const home =
    typeof entity.world === 'object' && entity.world
      ? (entity.world as { id: number; name?: string | null; slug?: string | null })
      : null
  const guest = !!home && Number(home.id) !== worldId
  const href = entity.slug ? `${base}/${encodeURIComponent(entity.slug)}` : null
  const showActions = signedIn || Boolean(editHref)

  const meta = (
    <div className={styles.entityMeta}>
      <span aria-hidden="true">{typeInfo?.glyph}</span>
      {typeInfo?.singular ?? 'Запись'}
      {entity.code && <span className={styles.code}>{entity.code}</span>}
    </div>
  )
  const title = <h2>{href ? <a href={href}>{entity.name}</a> : entity.name}</h2>
  const summary = entity.summary ? <p>{entity.summary}</p> : null
  // v0.6.26 — картинка карточки кликабельна так же, как название.
  // Ссылка дублирует заголовок, поэтому убрана из обхода табом и от экранных дикторов.
  const coverInner = (
    <CoverImage
      src={coverSrc}
      alt={image ? mediaAlt(entity.image) : ''}
      fallback={
        <span className={styles.coverGlyph} aria-hidden="true">
          {typeInfo?.glyph}
        </span>
      }
    />
  )
  const cover = href ? (
    <a
      className={styles.cover}
      href={href}
      tabIndex={-1}
      aria-hidden="true"
      data-kind={image ? undefined : entity.type}
    >
      {coverInner}
    </a>
  ) : (
    <div className={styles.cover} data-kind={image ? undefined : entity.type}>
      {coverInner}
    </div>
  )
  const badges = (
    <div className={styles.cardBadges}>
      {entity.stage && (
        <span className={styles.stage} data-stage={entity.stage}>
          {stageLabels[entity.stage as keyof typeof stageLabels]}
        </span>
      )}
      {entity.visibility && (
        <span className={styles.access} data-access={entity.visibility}>
          {visibilityLabels[entity.visibility as keyof typeof visibilityLabels]}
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
  )
  const actions = showActions ? (
    <div className={styles.cardActions}>
      {signedIn && (
        <FavoriteButton entityId={Number(entity.id)} initial={favorite} />
      )}
      {editHref && (
        <a className={styles.cardEdit} href={editHref}>
          {editLabel || 'Редактировать'}
        </a>
      )}
    </div>
  ) : null

  if (view === 'list') {
    return (
      <article className={styles.row} key={entity.id}>
        {href ? (
          <a
            className={styles.rowGlyph}
            href={href}
            tabIndex={-1}
            aria-hidden="true"
          >
            <CoverImage
              src={coverSrc}
              fallback={<span>{typeInfo?.glyph}</span>}
            />
          </a>
        ) : (
          <div className={styles.rowGlyph} aria-hidden="true">
            <CoverImage
              src={coverSrc}
              fallback={<span>{typeInfo?.glyph}</span>}
            />
          </div>
        )}
        <div className={styles.rowMain}>
          {meta}
          {title}
          {summary}
        </div>
        <div className={styles.rowSide}>
          {badges}
          {actions}
        </div>
      </article>
    )
  }

  return (
    <article className={styles.card} key={entity.id}>
      {cover}
      <div className={styles.cardBody}>
        {meta}
        {title}
        {summary}
        {badges}
        {actions}
      </div>
    </article>
  )
}
