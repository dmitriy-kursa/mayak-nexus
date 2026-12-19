import { RichText } from "@payloadcms/richtext-lexical/react";
import { entityType, stageLabels, visibilityLabels } from "@/lib/entities";
import { mediaAlt, mediaUrl } from "@/lib/media";
import s from "./review.module.css";

/**
 * Содержимое заявки в очереди. Одинаково для одиночной заявки и для каждой
 * заявки внутри пакета: Куратору нужно прочитать всё, что он решает, —
 * тип, мир, видимость, автора, описание, связанные записи, картинку, текст
 * и теги.
 */
export function EntityView({
  entity,
  author,
  relatedNames,
}: {
  entity: any;
  author: string;
  relatedNames: Map<number, { name: string; type: string }>;
}) {
  const info = entityType(entity.type);
  const world =
    typeof entity.world === "object" && entity.world ? entity.world : null;
  const created = new Date(entity.createdAt).toLocaleDateString("ru-RU", {
    timeZone: "UTC",
    day: "numeric",
    month: "long",
    year: "numeric",
  });

  return (
    <>
      <div className={s.meta}>
        <span>
          <b aria-hidden="true">{info?.glyph}</b>{" "}
          {info?.singular ?? "Запись"}
          {entity.code && <i className={s.code}>{entity.code}</i>}
        </span>
        <span>{world?.name ?? "Мир не указан"}</span>
        <span>
          {entity.visibility !== "public"
            ? visibilityLabels[
                entity.visibility as keyof typeof visibilityLabels
              ]
            : "Открытая"}
          {entity.gameDate
            ? ` · игра ${new Date(entity.gameDate).toLocaleDateString("ru-RU")}`
            : ""}
        </span>
        {entity.affectsWorlds && (
          <span className={s.flag}>Затрагивает другие миры</span>
        )}
        <span className={s.stage} data-stage={entity.stage}>
          {stageLabels[entity.stage as keyof typeof stageLabels]}
        </span>
      </div>

      <h2>{entity.name}</h2>
      <p className={s.by}>
        {author} · {created}
      </p>

      {entity.summary && <p className={s.summary}>{entity.summary}</p>}
      {entity.related?.length ? (
        <div className={s.links}>
          <small>Связанные записи</small>
          <ul>
            {entity.related.map((row: any, index: number) => {
              const id =
                typeof row.entity === "number"
                  ? row.entity
                  : (row.entity?.id ?? 0);
              const found = relatedNames.get(id);
              return (
                <li key={row.id ?? index}>
                  <span aria-hidden="true">
                    {entityType(found?.type)?.glyph ?? "·"}
                  </span>
                  <span>
                    {found?.name ?? `Запись №${id}`}
                    {row.label && <i> · {row.label}</i>}
                  </span>
                </li>
              );
            })}
          </ul>
        </div>
      ) : null}
      {mediaUrl(entity.image) && (
        // eslint-disable-next-line @next/next/no-img-element
        <img
          className={s.preview}
          src={mediaUrl(entity.image)}
          alt={mediaAlt(entity.image)}
        />
      )}
      {entity.body?.root?.children?.length ? (
        <details className={s.body}>
          <summary>Показать текст заявки</summary>
          <div className={s.rich}>
            <RichText data={entity.body} />
          </div>
        </details>
      ) : (
        <p className={s.summary}>Автор не добавил основной текст.</p>
      )}

      {entity.tags?.length ? (
        <div className={s.tags}>
          {entity.tags.map((tag: any) => (
            <span key={tag.id ?? tag.tag}>{tag.tag}</span>
          ))}
        </div>
      ) : null}
    </>
  );
}
