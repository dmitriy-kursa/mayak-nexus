import { notFound, redirect } from "next/navigation";
import { RichText } from "@payloadcms/richtext-lexical/react";
import { atLeast } from "@/access";
import { CABINET } from "@/lib/cabinet";
import { entityType, stageLabels, visibilityLabels } from "@/lib/entities";
import { session } from "../../../session";
import { worldsFor } from "../materials/model";
import { Chips, Crumbs, PageHead } from "../../_ui/parts";
import { TableDesk, type TableRecord } from "./TableDesk";
import s from "./table.module.css";

export const dynamic = "force-dynamic";

export const metadata = {
  title: "Стол мастера · Маяк Междумирья",
  robots: { index: false },
};

/**
 * TABLE-01 (v0.6.7) — «Стол мастера».
 *
 * Страница мастера на время партии: слева закреплённое, недавнее и все
 * доступные записи канона этого мира; в центре карточка выбранной записи
 * (права чтения проверяет Payload); справа личные заметки и быстрые NPC.
 * Заметки и закрепления — только в браузере (см. `src/lib/tableHandoff.ts`),
 * сервер их не хранит и заявок из них не создаёт. «Перенести в итоги» ведёт
 * в «Итоги игры» с уже заполненной формой.
 */
export default async function TablePage({
  searchParams,
}: {
  searchParams: Promise<{ world?: string; card?: string }>;
}) {
  const { payload, user } = await session();
  if (!user) redirect("/login?next=/workspace/table");
  if (!atLeast(user, "gm")) notFound();

  const q = await searchParams;
  const worlds = await worldsFor(payload, user);
  const asked = typeof q.world === "string" ? q.world : "";
  const picked = asked
    ? worlds.find((world) => String(world.id) === asked)
    : worlds[0];

  if (!picked) {
    return (
      <main className={s.main}>
        <Crumbs items={[{ label: "Стол мастера" }]} />
        <PageHead title="Стол мастера" />
        <section className={s.card}>
          {asked && worlds.length > 0 ? (
            <>
              <h2>Мир недоступен</h2>
              <p>
                Мир, на который вы перешли, больше не входит в ваши
                назначения. Выберите доступный — стол откроется с ним.
              </p>
              <p>
                {worlds.map((world, index) => (
                  <span key={world.id}>
                    {index > 0 && " · "}
                    <a href={`${CABINET.table}?world=${world.id}`}>
                      {world.name}
                    </a>
                  </span>
                ))}
              </p>
              <p>
                <a href={CABINET.worlds}>← Мои миры</a>
              </p>
            </>
          ) : (
            <>
              <h2>Пока нечего поставить на стол</h2>
              <p>
                «Стол мастера» открывается тем, кто ведёт игру: нужно
                назначение Мастером в опубликованном мире. Открытые статьи
                мира можно читать в каталоге.
              </p>
              <p>
                <a href={CABINET.worlds}>← Мои миры</a> ·{" "}
                <a href={CABINET.catalog}>Каталог миров</a>
              </p>
            </>
          )}
        </section>
      </main>
    );
  }

  // Записи канона этого мира, доступные мастеру: то же, что в энциклопедии, —
  // опубликовано, стадия «канон», не предложение. Права режет Payload.
  const recordsRes = await payload
    .find({
      collection: "entities",
      user,
      overrideAccess: false,
      draft: false,
      depth: 0,
      pagination: false,
      limit: 0,
      sort: "name",
      where: {
        and: [
          { world: { equals: picked.id } },
          { stage: { equals: "canon" } },
          { _status: { equals: "published" } },
          { proposalFor: { equals: null } },
        ],
      },
      select: { name: true, type: true },
    })
    .catch(() => null);

  const records: TableRecord[] = (recordsRes?.docs ?? []).map(
    (doc: { id: number | string; name?: string | null; type?: string | null }) => ({
      id: Number(doc.id),
      name: String(doc.name ?? ""),
      type: String(doc.type ?? ""),
    }),
  );

  const cardAsked =
    typeof q.card === "string" && /^[1-9]\d{0,9}$/.test(q.card)
      ? Number(q.card)
      : 0;
  let cardDoc: any = null;
  if (cardAsked && records.some((record) => record.id === cardAsked)) {
    cardDoc = await payload
      .findByID({
        collection: "entities",
        id: cardAsked,
        user,
        overrideAccess: false,
        draft: false,
        depth: 0,
      })
      .catch(() => null);
  }

  const info = cardDoc ? entityType(cardDoc.type) : null;
  const published = cardDoc as
    | {
        name?: string | null;
        summary?: string | null;
        body?: any;
        slug?: string | null;
        visibility?: string | null;
        stage?: string | null;
      }
    | null;

  const card = published ? (
    <article className={s.cardDoc}>
      <div className={s.cardMeta}>
        <span>
          <b aria-hidden="true">{info?.glyph}</b>{" "}
          {info?.singular ?? "Запись"}
        </span>
        <span>
          {visibilityLabels[
            published.visibility as keyof typeof visibilityLabels
          ] ?? "Видимость не указана"}
        </span>
        <span>
          {stageLabels[published.stage as keyof typeof stageLabels] ?? ""}
        </span>
      </div>
      <h3>{published.name}</h3>
      {published.summary && <p className={s.cardSummary}>{published.summary}</p>}
      {published.body && (
        <div className={s.cardBody}>
          <RichText data={published.body} />
        </div>
      )}
      {published.slug && picked.slug && (
        <p className={s.cardFoot}>
          <a
            href={`/worlds/${encodeURIComponent(picked.slug)}/${encodeURIComponent(published.slug)}`}
          >
            Открыть запись целиком →
          </a>
        </p>
      )}
    </article>
  ) : null;

  return (
    <main className={s.main}>
      <Crumbs items={[{ label: "Стол мастера" }]} />
      <PageHead
        title="Стол мастера"
        lead="Место мастера за партией: слева записи мира, в центре карточка, справа личные заметки. Это не предпросмотр «Как игрок»: записи открыты с правами мастера, а заметки видите только вы."
      />
      {worlds.length > 1 && (
        <Chips
          label="Мир"
          items={worlds.map((world) => ({
            href: `${CABINET.table}?world=${world.id}`,
            label: world.name,
            current: world.id === picked.id,
          }))}
        />
      )}
      <TableDesk
        userId={Number(user.id)}
        world={{ id: Number(picked.id), name: picked.name }}
        records={records}
        recordsFailed={recordsRes === null}
        cardId={cardAsked || null}
        card={card}
        quickHref={`${CABINET.quick}?world=${picked.id}`}
      />
    </main>
  );
}
