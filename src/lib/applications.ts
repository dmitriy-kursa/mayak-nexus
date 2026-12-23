import type { Payload, PayloadRequest } from "payload";
import type { Application } from "@/payload-types";

/**
 * Несколько операций локального API одной транзакцией БД: либо применяются все
 * изменения, либо ни одно. Если адаптер транзакций не умеет, операции идут
 * подряд, как раньше.
 */
export async function withTransaction<T>(
  payload: Payload,
  run: (req: Partial<PayloadRequest>) => Promise<T>,
): Promise<T> {
  const db = payload.db;
  const id = db?.beginTransaction ? await db.beginTransaction() : null;
  if (id === null || id === undefined) return run({});
  const req: Partial<PayloadRequest> = { transactionID: id };
  try {
    const result = await run(req);
    await db.commitTransaction(id);
    return result;
  } catch (error) {
    await db.rollbackTransaction(id).catch(() => {});
    throw error;
  }
}

/** Состояния пакета заявок в кабинете: одно слово — один экран. */
export type ApplicationState =
  | "draft"
  | "waiting"
  | "revision"
  | "approved"
  | "canon";

export const applicationStateLabels: Record<ApplicationState, string> = {
  draft: "Черновик",
  waiting: "На рассмотрении",
  revision: "На доработке",
  approved: "Одобрено",
  canon: "Канон",
};

/**
 * Состояние пакета заявок:
 * черновик → на рассмотрении → канон либо на доработке (и снова на рассмотрении).
 */
export function applicationState(
  a: Pick<Application, "submittedAt" | "needsChanges" | "stage">,
): ApplicationState {
  if (a.needsChanges === true) return "revision";
  if (!a.submittedAt) return "draft";
  if (a.stage === "canon") return "canon";
  if (a.stage === "approved") return "approved";
  return "waiting";
}

/** Запись можно включить в заявку или поправить, пока она черновик либо на доработке. */
export const editableEntity = (e: {
  _status?: string | null;
  needsChanges?: boolean | null;
}) => e._status === "draft" || e.needsChanges === true;

/** Номер документа или null: связи приходят и числом, и объектом. */
export const refId = (value: unknown): number | null => {
  const id = Number(
    typeof value === "object" && value ? (value as { id?: unknown }).id : value,
  );
  return Number.isSafeInteger(id) && id > 0 ? id : null;
};

/** Список изменений заявки, приведённый к числам. */
export const changeIds = (value: unknown): number[] => [
  ...new Set(
    (Array.isArray(value) ? value : [])
      .map(refId)
      .filter((id): id is number => id !== null),
  ),
];

/** Запись входит в пакет заявок, который ждёт решения Куратора? */
export async function inBundle(
  payload: Payload,
  entityId: number,
): Promise<boolean> {
  const found = await payload
    .find({
      collection: "applications",
      overrideAccess: true,
      draft: false,
      depth: 0,
      limit: 1,
      pagination: false,
      where: {
        and: [
          { changes: { in: [entityId] } },
          { submittedAt: { not_equals: null } },
          { needsChanges: { not_equals: true } },
          { stage: { in: ["draft", "approved"] } },
        ],
      },
    })
    .catch(() => null);
  return Boolean(found?.docs?.length);
}

/**
 * Отправка заявки Куратору: изменения публикуются тем же путём, что и
 * «Отправить на рассмотрение» у материала, затем заявка встаёт в очередь.
 *
 * GAME-01 (v0.6.6): публикация всех заявок пакета и отметка «отправлено» идут
 * одной транзакцией. Если хотя бы одна запись не публикуется, не меняется
 * ничего: частичной публикации нет.
 */
export async function submitBundle(
  payload: Payload,
  user: any,
  id: number,
): Promise<"ok" | "invalid" | "denied"> {
  const app = await payload
    .findByID({
      collection: "applications",
      id,
      user,
      overrideAccess: false,
      draft: false,
      depth: 0,
    })
    .catch(() => null);
  if (!app) return "denied";
  // Уже на рассмотрении — ничего не делаем.
  if (app.submittedAt && app.needsChanges !== true) return "invalid";
  const ids = changeIds(app.changes);
  if (!ids.length) return "invalid";

  // Сначала проверяем каждую запись, затем одним действием публикуем всё.
  const ready: any[] = [];
  for (const entityId of ids) {
    const entity = await payload
      .findByID({
        collection: "entities",
        id: entityId,
        user,
        overrideAccess: false,
        draft: true,
        depth: 0,
      })
      .catch(() => null);
    if (!entity) return "denied";
    if (entity._status === "published" && entity.needsChanges !== true) continue;
    ready.push(entity);
  }

  await withTransaction(payload, async (req) => {
    for (const entity of ready) {
      await payload.update({
        collection: "entities",
        id: entity.id,
        user,
        overrideAccess: false,
        draft: false,
        overrideLock: false,
        depth: 0,
        req,
        context: { writerStamp: entity.updatedAt, keepRevision: false },
        data: { _status: "published" },
      });
    }
    await payload.update({
      collection: "applications",
      id,
      user,
      overrideAccess: false,
      depth: 0,
      req,
      context: { submitted: true },
      data: { stage: "draft" },
    });
  });
  return "ok";
}

/**
 * Решение по пакету заявок: одна судьба на все его заявки.
 * Сначала проверяем, что все изменения ещё ждут решения, и только потом
 * переводим их — чтобы заявка не распалась на половину.
 */
export async function decideApplication(
  payload: Payload,
  user: any,
  id: number,
  revision: boolean,
  reason: string,
): Promise<"ok" | "invalid" | "denied"> {
  const app = await payload
    .findByID({
      collection: "applications",
      id,
      user,
      overrideAccess: false,
      draft: false,
      depth: 0,
    })
    .catch(() => null);
  if (!app) return "denied";
  if (
    !app.submittedAt ||
    app.needsChanges === true ||
    !["draft", "approved"].includes(app.stage)
  )
    return "invalid";
  const ids = changeIds(app.changes);
  if (!ids.length) return "invalid";

  const rows = (
    await payload.find({
      collection: "entities",
      user,
      overrideAccess: false,
      draft: false,
      depth: 0,
      limit: 0,
      pagination: false,
      where: { id: { in: ids } },
      select: { updatedAt: true, stage: true, _status: true, needsChanges: true },
    })
  ).docs as any[];
  if (rows.length !== ids.length) return "invalid";
  if (
    rows.some(
      (row) =>
        row._status !== "published" ||
        row.needsChanges === true ||
        !["approved", "draft"].includes(row.stage),
    )
  )
    return "invalid";

  // GAME-01 (v0.6.6): решение по пакету — одной транзакцией: либо все записи и история
  // переходят вместе, либо ничего не меняется и пакет остаётся на рассмотрении.
  await withTransaction(payload, async (req) => {
    for (const row of rows)
      await payload.update({
        collection: "entities",
        id: row.id,
        user,
        overrideAccess: false,
        draft: false,
        overrideLock: false,
        depth: 0,
        req,
        context: { queueStamp: row.updatedAt, revision, reason, bundle: true },
        data: { stage: "canon" },
      });

    await payload.update({
      collection: "applications",
      id,
      user,
      overrideAccess: false,
      depth: 0,
      req,
      context: { decision: true, revision, reason },
      data: { stage: revision ? "draft" : "canon" },
    });
  });
  return "ok";
}
