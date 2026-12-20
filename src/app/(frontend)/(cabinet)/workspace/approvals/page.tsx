import { notFound, redirect } from "next/navigation";
import { atLeast } from "@/access";
import { refId } from "@/lib/approvals";
import { cardSelect } from "@/lib/entities";
import { session } from "../../../session";
import { EntityView } from "../../review/EntityView";
import { answer } from "./actions";
import s from "../workspace.module.css";
import { Crumbs, PageHead } from "../../_ui/parts";

export const metadata = {
  title: "Согласования · Маяк Междумирья",
  robots: { index: false },
};
export const dynamic = "force-dynamic";

const messages = {
  agreed: "Согласовано. Решение записано в историю согласований.",
  returned:
    "Запись возвращена автору на доработку. Комментарий сохранён в истории.",
} as const;

const errors = {
  rights: "Для согласований нужны права Куратора.",
  canon:
    "Запись уже в каноне: вернуть её автору нельзя, можно только согласовать.",
  invalid: "Опишите, что нужно исправить: без комментария запись не вернуть.",
  denied: "Согласование уже решено или недоступно.",
} as const;

export default async function ApprovalsPage({
  searchParams,
}: {
  searchParams: Promise<{ done?: string; error?: string }>;
}) {
  const query = await searchParams;
  const { payload, user } = await session();
  if (!user) redirect("/login?next=/workspace/approvals");
  if (!atLeast(user, "curator")) notFound();

  // v0.6.2 — Администратор и Хранитель отвечают по любому миру, даже не будучи
  // его Куратором: им видны согласования всех опубликованных миров.
  const admin = atLeast(user, "admin");
  const curated = await payload.find({
    collection: "worlds",
    user,
    overrideAccess: false,
    draft: false,
    depth: 0,
    pagination: false,
    limit: 0,
    sort: "name",
    where: admin
      ? { _status: { equals: "published" } }
      : {
          and: [
            { _status: { equals: "published" } },
            { curators: { in: [user.id] } },
          ],
        },
    select: { name: true },
  });
  const myWorldIds = curated.docs.map((w) => w.id);

  const pending = myWorldIds.length
    ? await payload
        .find({
          collection: "approvals",
          user,
          overrideAccess: false,
          draft: false,
          depth: 0,
          pagination: false,
          limit: 0,
          sort: "createdAt",
          where: {
            and: [
              { decision: { equals: "pending" } },
              { world: { in: myWorldIds } },
            ],
          },
        })
        .then((r) => r.docs)
    : [];

  const entityIds = [
    ...new Set(
      pending
        .map((row) => refId(row.entity))
        .filter((id): id is number => id !== null),
    ),
  ];

  const entities = entityIds.length
    ? (
        await payload.find({
          collection: "entities",
          user,
          overrideAccess: false,
          draft: false,
          depth: 1,
          pagination: false,
          limit: 0,
          where: { id: { in: entityIds } },
          select: cardSelect,
        })
      ).docs
    : [];
  const entityById = new Map<number, any>(entities.map((e) => [e.id, e]));

  // Названия миров — и затронутых, и домашних: карточке нужны все.
  const worlds = await payload.find({
    collection: "worlds",
    overrideAccess: true,
    draft: false,
    depth: 0,
    pagination: false,
    limit: 0,
    select: { name: true },
  });
  const worldNames = new Map<number, string>(
    worlds.docs.map((w) => [w.id, w.name]),
  );

  const authorIds = [
    ...new Set(
      entities
        .map((e: any) =>
          typeof e.author === "object" && e.author ? e.author.id : Number(e.author),
        )
        .filter((id) => Number.isSafeInteger(id) && id > 0),
    ),
  ];
  const authorNames = new Map<number, string>(
    authorIds.length
      ? (
          await payload.find({
            collection: "users",
            overrideAccess: true,
            depth: 0,
            pagination: false,
            limit: 0,
            where: { id: { in: authorIds } },
            select: { displayName: true },
          })
        ).docs.map((u) => [u.id, u.displayName])
      : [],
  );

  const relatedIds = [
    ...new Set(
      entities
        .flatMap((e: any) => e.related ?? [])
        .map((row: any) =>
          typeof row.entity === "number" ? row.entity : row.entity?.id,
        )
        .filter((id): id is number => typeof id === "number"),
    ),
  ];
  const relatedNames = new Map<number, { name: string; type: string }>(
    relatedIds.length
      ? (
          await payload.find({
            collection: "entities",
            overrideAccess: true,
            draft: false,
            depth: 0,
            pagination: false,
            limit: 0,
            where: { id: { in: relatedIds } },
            select: { name: true, type: true },
          })
        ).docs.map((e) => [e.id, { name: e.name, type: e.type ?? "" }])
      : [],
  );

  // Ход согласований по каждой записи: видно, кто уже согласился.
  const allApprovals = entityIds.length
    ? (
        await payload.find({
          collection: "approvals",
          overrideAccess: true,
          draft: false,
          depth: 0,
          pagination: false,
          limit: 0,
          where: { entity: { in: entityIds } },
        })
      ).docs
    : [];
  const approvalsByEntity = new Map<number, any[]>();
  for (const row of allApprovals) {
    const id = refId(row.entity);
    if (!id) continue;
    approvalsByEntity.set(id, [...(approvalsByEntity.get(id) ?? []), row]);
  }

  return (
    <main className={s.main}>
      <Crumbs items={[{ label: "Согласования" }]} />
      <PageHead
        kicker={
          admin
            ? "Согласования миров"
            : "Рабочее пространство Куратора"
        }
        title="Согласования"
        lead={
          admin
            ? "Межмировые события во всех опубликованных мирах. Администратор и Хранитель отвечают по любому миру, даже не будучи его Куратором."
            : "Межмировые события, которые затрагивают ваши миры. Прочитайте запись и согласуйте изменения или верните автору на доработку с комментарием. Пока согласны не все затронутые миры, запись не уходит в канон."
        }
      />

      {typeof query.done === "string" &&
        messages[query.done as keyof typeof messages] && (
          <p className={s.notice} role="status">
            {messages[query.done as keyof typeof messages]}
          </p>
        )}
      {typeof query.error === "string" &&
        errors[query.error as keyof typeof errors] && (
          <p className={s.fail} role="alert">
            {errors[query.error as keyof typeof errors]}
          </p>
        )}

      {!myWorldIds.length && (
        <section className={s.panel}>
          <h2>Курируемых миров нет</h2>
          <p>
            Согласования приходят Кураторам затронутых миров. Миры, в которых вы
            назначены Куратором, появятся здесь.
          </p>
        </section>
      )}

      {myWorldIds.length > 0 && !pending.length && (
        <p className={s.empty}>
          Согласований, ждущих вашего ответа, нет. Когда автор отправит
          межмировое событие, задевающее ваш мир, оно появится здесь.
        </p>
      )}

      {pending.map((row) => {
        const entity = entityById.get(refId(row.entity) ?? 0);
        const worldName = worldNames.get(refId(row.world) ?? 0) ?? "Ваш мир";
        if (!entity)
          return (
            <section key={row.id} className={s.panel}>
              <small>Согласование · {worldName}</small>
              <h2>Запись недоступна</h2>
              <p>
                Автор изменил или убрал запись из согласования. Проверьте
                очередь заявок своего мира.
              </p>
            </section>
          );
        const authorId =
          typeof entity.author === "object" && entity.author
            ? entity.author.id
            : Number(entity.author);
        const author = authorNames.get(authorId) ?? "Автор не указан";
        return (
          <article key={row.id} className={s.panel} id={`approval-${row.id}`}>
            <small>
              Согласование · {worldName} ·{" "}
              {entity.stage === "canon"
                ? "запись уже в каноне: согласие покажет её в энциклопедии вашего мира"
                : "вопрос к Куратору мира"}
            </small>
            <EntityView
              entity={entity}
              author={author}
              relatedNames={relatedNames}
              worldNames={worldNames}
              approvals={approvalsByEntity.get(entity.id) ?? []}
            />
            <div className={s.acts}>
              <form action={answer}>
                <input type="hidden" name="approval" value={row.id} />
                <button>Согласовать</button>
              </form>
              {entity.stage !== "canon" && (
                <details>
                  <summary>Вернуть на доработку</summary>
                  <form action={answer} className={s.fields}>
                    <input type="hidden" name="approval" value={row.id} />
                    <input type="hidden" name="intent" value="return" />
                    <label className={s.field}>
                      <span>Что нужно исправить?</span>
                      <textarea
                        name="note"
                        rows={3}
                        required
                        maxLength={2000}
                      />
                    </label>
                    <button className={s.ghost}>Отправить автору</button>
                  </form>
                </details>
              )}
            </div>
          </article>
        );
      })}
    </main>
  );
}
