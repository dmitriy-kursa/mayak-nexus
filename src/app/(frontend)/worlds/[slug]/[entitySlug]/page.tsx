import { atLeast } from "@/access";
import { notFound } from "next/navigation";
import { RichText } from "@payloadcms/richtext-lexical/react";
import type { Entity } from "@/payload-types";
import { entityDefaultCover, entityType, stageLabels, visibilityLabels } from "@/lib/entities"
import { mediaAlt, mediaUrl } from "@/lib/media";
import { fragmentsSource, openedKeysFor, openedMaterials } from "@/lib/openings";
import { agreedEntityIds, guestTypes } from "@/lib/approvals";
import { canProposeChange } from "@/lib/proposals";
import { isFavorite } from "@/lib/favorites";
import { FavoriteButton } from "../FavoriteButton";
import { CoverImage } from "../CoverImage";
import { WorldDescription } from "../../WorldDescription";
import { session } from "../../../session";
import styles from "../../worlds.module.css";

export const metadata = { title: "Запись архива · Маяк Междумирья" };
export const dynamic = "force-dynamic";

function Section({
  title,
  data,
  closed,
}: {
  title: string;
  data: Entity["body"];
  closed?: { source?: string | null };
}) {
  if (
    !data?.root?.children?.some(
      (node) =>
        node.type !== "paragraph" ||
        (Array.isArray(node.children) && node.children.length > 0),
    )
  )
    return null;
  return (
    <section className={styles.panel}>
      <h2>{title}</h2>
      {closed ? (
        <WorldDescription data={data} source={closed.source} />
      ) : (
        <RichText data={data} />
      )}
    </section>
  );
}

export default async function EntityPage({
  params,
}: {
  params: Promise<{ slug: string; entitySlug: string }>;
}) {
  const { slug, entitySlug } = await params;
  const { payload, user } = await session();
  const {
    docs: [world],
  } = await payload.find({
    collection: "worlds",
    user,
    overrideAccess: false,
    draft: false,
    where: {
      and: [{ slug: { equals: slug } }, { _status: { equals: "published" } }],
    },
    depth: 0,
    limit: 1,
    select: { name: true, slug: true },
  });
  if (!world) notFound();

  // v0.6.1 — межмировые персонажи и артефакты: запись, согласованная этим миром,
  // открывается и здесь, хотя её родной мир другой.
  const guests = await agreedEntityIds(payload, world.id);
  const inWorld: any = guests.length
    ? {
        or: [
          { world: { equals: world.id } },
          { and: [{ id: { in: guests } }, { type: { in: guestTypes } }] },
        ],
      }
    : { world: { equals: world.id } };
  const {
    docs: [entity],
  } = await payload.find({
    collection: "entities",
    user,
    overrideAccess: false,
    draft: false,
    depth: 1,
    limit: 1,
    where: {
      and: [
        inWorld,
        { stage: { equals: "canon" } },
        { slug: { equals: entitySlug } },
        { _status: { equals: "published" } },
        // REV-01: документ-предложение не открывается как запись канона.
        { proposalFor: { equals: null } },
      ],
    },
  });
  if (!entity) notFound();

  const homeWorld =
    typeof entity.world === "object" && entity.world
      ? (entity.world as { id: number; name?: string | null; slug?: string | null })
      : null;
  const guest = !!homeWorld && homeWorld.id !== world.id;

  const relatedIds = (entity.related ?? [])
    .map((item) =>
      typeof item.entity === "number" ? item.entity : item.entity?.id,
    )
    .filter((id): id is number => typeof id === "number");
  const readable = relatedIds.length
    ? (
        await payload.find({
          collection: "entities",
          user,
          overrideAccess: false,
          draft: false,
          depth: 0,
          limit: 50,
          where: {
            and: [
              { id: { in: relatedIds } },
              { stage: { equals: "canon" } },
              { proposalFor: { equals: null } },
              {
                or: [
                  { world: { equals: world.id } },
                  ...(guest && homeWorld && guests.length
                    ? [
                        {
                          and: [
                            { id: { in: guests } },
                            { type: { in: guestTypes } },
                          ],
                        },
                      ]
                    : []),
                ],
              },
              { _status: { equals: "published" } },
            ],
          },
          select: { name: true, slug: true, type: true },
        })
      ).docs
    : [];
  const byId = new Map(readable.map((item) => [item.id, item]));

  const typeInfo = entityType(entity.type);
  const image = mediaUrl(entity.image);
  // v0.6.29 — своей картинки нет: показываем нейтральную картинку типа записи.
  const coverSrc = image ?? entityDefaultCover(entity.type);
  const author =
    typeof entity.author === "object" &&
    entity.author &&
    "displayName" in entity.author
      ? entity.author.displayName
      : undefined;
  const base = `/worlds/${encodeURIComponent(slug)}`;
  const staff = atLeast(user, "admin");

  // Закрытые фрагменты записи: команда мира видит все, получателю открываются
  // только ключи, выданные Открытием (бессрочно, пока выдача не отозвана).
  let fragmentSource = entity.closedFragments ?? null;
  if (!fragmentSource && user) {
    const opened = await openedMaterials(payload, user.id);
    const keys = openedKeysFor(opened, { entityId: entity.id });
    if (keys.length) {
      const full = await payload
        .findByID({
          collection: "entities",
          id: entity.id,
          overrideAccess: true,
          depth: 0,
          select: { closedFragments: true },
        })
        .catch(() => null);
      fragmentSource = fragmentsSource(full?.closedFragments, keys);
    }
  }

  // REV-01: предложить изменение канона может Мастер этого мира и выше.
  const canPropose = user ? await canProposeChange(payload, user, world.id) : false;
  // v0.6.16: звёздочка «В избранное» — любому вошедшему пользователю.
  const favorite = user ? await isFavorite(payload, user.id, entity.id) : false;

  return (
    <main className={styles.main}>
      <div className={styles.crumb}>
        <a href="/">Главная</a> / <a href="/worlds">Миры</a> /{" "}
        <a href={base}>{world.name}</a> / {entity.name}
      </div>
      <section className={styles.entityHero}>
        <div>
          <div className={styles.entityMeta}>
            <span aria-hidden="true">{typeInfo?.glyph}</span>
            {typeInfo?.singular ?? "Запись"}
            {entity.code && <span className={styles.code}>{entity.code}</span>}
          </div>
          <h1>{entity.name}</h1>
          <div className={styles.badges}>
            <span className={styles.stage} data-stage={entity.stage}>
              {stageLabels[entity.stage]}
            </span>
            {entity.visibility && (
              <span className={styles.access} data-access={entity.visibility}>
                {visibilityLabels[entity.visibility]}
              </span>
            )}
            {guest && homeWorld && (
              <a
                className={styles.guest}
                href={`/worlds/${encodeURIComponent(homeWorld.slug ?? "")}`}
              >
                Межмировая запись · родной мир: {homeWorld.name}
              </a>
            )}
          </div>
          {entity.summary && <p>{entity.summary}</p>}
          {entity.type === "event" &&
            (entity.era || entity.inWorldDate || entity.inChronicle) && (
              <p className={styles.chronicleStamp}>
                {entity.era && <span>{entity.era}</span>}
                {entity.inWorldDate && <span>{entity.inWorldDate}</span>}
                {entity.inChronicle && (
                  <a href={`${base}?tab=chronicle`}>В летописи мира →</a>
                )}
              </p>
            )}
          {entity.tags?.length ? (
            <div className={styles.tags}>
              {entity.tags.map((tag) => (
                <span className={styles.tag} key={tag.id ?? tag.tag}>
                  {tag.tag}
                </span>
              ))}
            </div>
          ) : null}
          {author && <p className={styles.byline}>Автор записи: {author}</p>}
          {(user || staff || canPropose) && <div className={styles.heroActions}>
            {user && <FavoriteButton entityId={entity.id} initial={favorite} />}
            {canPropose && !entity.proposalFor && (
              <a className={styles.cardEdit} href={`/workspace/create?edit=${entity.id}`}>
                {staff ? "Редактировать запись" : "Предложить изменение"}
              </a>
            )}
            {staff && <a className={styles.cardEdit} href={"/admin/collections/entities/" + entity.id}>Админ-панель ↗</a>}
          </div>}
        </div>
        {coverSrc && (
          <CoverImage src={coverSrc} alt={image ? mediaAlt(entity.image) : ""} />
        )}
      </section>

      <div className={styles.sections}>
        <Section
          title="Описание"
          data={entity.body}
          closed={{ source: fragmentSource }}
        />
        {atLeast(user, "gm") && (
          <Section title="Мастерская" data={entity.gmNotes} />
        )}
        {atLeast(user, "curator") && (
          <Section title="Секретная" data={entity.curatorNotes} />
        )}
        {atLeast(user, "lorekeeper") && (
          <Section title="Тайна" data={entity.ownerNotes} />
        )}

        {readable.length > 0 && (
          <section className={styles.panel}>
            <h2>Связанные записи</h2>
            <div className={styles.related}>
              {readable.map((item) => {
                const linked = byId.get(item.id)!;
                const label = (entity.related ?? []).find(
                  (row) =>
                    (typeof row.entity === "number"
                      ? row.entity
                      : row.entity?.id) === item.id,
                )?.label;
                const info = entityType(linked.type);
                const inner = (
                  <>
                    <span aria-hidden="true">{info?.glyph}</span>
                    <span>
                      {linked.name}
                      {label && <small>{label}</small>}
                    </span>
                    <span aria-hidden="true">{linked.slug ? "↗" : ""}</span>
                  </>
                );
                return linked.slug ? (
                  <a
                    key={item.id}
                    href={`${base}/${encodeURIComponent(linked.slug)}`}
                  >
                    {inner}
                  </a>
                ) : (
                  <span key={item.id} className={styles.relatedRow}>
                    {inner}
                  </span>
                );
              })}
            </div>
          </section>
        )}
      </div>

      <p className={styles.note}>
        <a href={base + "?tab=encyclopedia"}>← Энциклопедия мира</a>
      </p>
    </main>
  );
}
