import type { Payload, PayloadRequest } from "payload";
import { atLeast } from "@/access";
import type { Application } from "@/payload-types";
import { cleanupProposal, publishProposalDirect } from "./proposals";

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
 * Состояние заявки (записи-предложения). v0.6.18: пакет — только группировка,
 * поэтому состояние и пакета, и одиночной заявки считается по её записям.
 */
export function entityState(
  e: Pick<Application, "needsChanges" | "stage"> & { _status?: string | null },
): ApplicationState {
  if (e.needsChanges === true) return "revision";
  if (e._status === "draft") return "draft";
  if (e.stage === "canon") return "canon";
  if (e.stage === "approved") return "approved";
  return "waiting";
}

/** Состояние группы заявок: у всех в пакете оно одинаковое. */
export function packageState(
  entities: (Pick<Application, "needsChanges" | "stage"> & {
    _status?: string | null;
  })[],
): ApplicationState {
  if (!entities.length) return "canon";
  const states = entities.map(entityState);
  if (states.includes("revision")) return "revision";
  if (states.includes("waiting")) return "waiting";
  if (states.includes("draft")) return "draft";
  if (states.every((s) => s === "canon")) return "canon";
  return "approved";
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

/** Пакет (группировка), в который входит запись, или null. */
export async function bundleOf(
  payload: Payload,
  entityId: number,
): Promise<any | null> {
  const found = await payload
    .find({
      collection: "applications",
      overrideAccess: true,
      draft: false,
      depth: 0,
      limit: 1,
      pagination: false,
      where: { changes: { in: [entityId] } },
    })
    .catch(() => null);
  return found?.docs?.[0] ?? null;
}

/** Запись входит в пакет из нескольких заявок, который ждёт решения Куратора? */
export async function inBundle(
  payload: Payload,
  entityId: number,
): Promise<boolean> {
  const app = await bundleOf(payload, entityId);
  if (!app || changeIds(app.changes).length < 2) return false;
  return Boolean(app.submittedAt) && app.needsChanges !== true;
}

/**
 * Заявка выходит из пакета: решение по ней принято или её перенесли.
 * Если в пакете осталась одна заявка — пакет расформировывается (запись
 * группировки удаляется, заявка продолжает жить как одиночная).
 */
export async function leaveBundle(
  payload: Payload,
  user: any,
  entityId: number,
): Promise<void> {
  const app = await bundleOf(payload, entityId);
  if (!app) return;
  const rest = changeIds(app.changes).filter((id) => id !== entityId);
  if (rest.length >= 2) {
    await payload
      .update({
        collection: "applications",
        id: app.id,
        user,
        overrideAccess: false,
        depth: 0,
        context: { regroup: true },
        data: { changes: rest },
      })
      .catch(() => null);
    return;
  }
  await payload
    .delete({ collection: "applications", id: app.id, user, overrideAccess: false })
    .catch(() => null);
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

  // v0.6.22 — Администратор и Хранитель правят канон напрямую: правка записи канона
  // применяется сразу, без очереди и без отдельной записи-предложения.
  const direct = atLeast(user, "admin");
  const removed: number[] = [];
  await withTransaction(payload, async (req) => {
    for (const entity of ready) {
      if (direct && entity.proposalFor) {
        const outcome = await publishProposalDirect(payload, user, entity.id, req, {
          cleanup: false,
        });
        if (outcome !== "ok") throw new Error("proposal-not-applied");
        removed.push(Number(entity.id));
        continue;
      }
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
    // v0.6.24 — прямая публикация (Админ/Хранитель): всё ушло в канон сразу, заявка больше не нужна.
    // Раньше для новых записей (не предложений) пакет оставался: submittedAt ставился, стадия «draft»,
    // и он висел в «Заявках → В каноне», в счётчике очереди и в админке.
    const rest = direct ? [] : ids.filter((item) => !removed.includes(item));
    if (!rest.length) {
      await payload.delete({
        collection: "applications",
        id,
        overrideAccess: true,
        depth: 0,
        req,
      });
    } else {
      if (removed.length) {
        await payload.update({
          collection: "applications",
          id,
          overrideAccess: true,
          depth: 0,
          req,
          context: { regroup: true },
          data: { changes: rest },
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
    }
    for (const proposalId of removed) {
      await payload
        .delete({
          collection: "entities",
          id: proposalId,
          overrideAccess: true,
          depth: 0,
          req,
        })
        .catch(() => null);
    }
  });
  return "ok";
}

/**
 * Решение по пакету заявок: одна судьба на все его оставшиеся заявки.
 * Сначала проверяем, что все изменения ещё ждут решения, и только потом
 * переводим их — чтобы пакет не распался на половину. После решения пакет
 * расформировывается: все его заявки решены и в группировке больше не нуждаются.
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
  // Решение по пакету целиком — только пока в нём больше одной заявки.
  if (ids.length < 2) return "invalid";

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
      select: {
        updatedAt: true,
        stage: true,
        _status: true,
        needsChanges: true,
        proposalFor: true,
      },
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
  // Все заявки пакета должны быть в одном статусе.
  const stages = new Set(rows.map((row) => row.stage));
  if (stages.size > 1) return "invalid";

  // GAME-01 (v0.6.6): решение по пакету — одной транзакцией: либо все записи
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

    // Все заявки пакета решены — группировка больше не нужна.
    await payload.delete({
      collection: "applications",
      id,
      user,
      overrideAccess: false,
      req,
    });
  });
  // v0.6.22 — применённые предложения к канону убираем из админ-панели, чтобы не было дубля.
  if (!revision) {
    for (const row of rows as any[]) {
      if (row.proposalFor) await cleanupProposal(payload, row.id);
    }
  }
  return "ok";
}

/**
 * v0.6.24 — убрать пакеты, оставшиеся после прямой публикации (v0.6.22): заявка отправлена,
 * не возвращена на доработку, а все её изменения уже в каноне. Ждать им нечего: они
 * показывались как «Заявки → В каноне», считались в «Очереди заявок» и висели в админке.
 * Возвращает число удалённых пакетов.
 */
export async function pruneAppliedApplications(payload: Payload): Promise<number> {
  const apps = await payload
    .find({
      collection: "applications",
      overrideAccess: true,
      draft: false,
      depth: 0,
      pagination: false,
      limit: 0,
      where: {
        and: [
          { submittedAt: { not_equals: null } },
          { needsChanges: { not_equals: true } },
          { stage: { in: ["draft", "approved"] } },
        ],
      },
      select: { changes: true },
    })
    .catch(() => null);
  const list = (apps?.docs ?? []) as any[];
  if (!list.length) return 0;
  const ids = [...new Set(list.flatMap((row) => changeIds(row.changes)))];
  if (!ids.length) return 0;
  const found = await payload
    .find({
      collection: "entities",
      overrideAccess: true,
      draft: true,
      depth: 0,
      pagination: false,
      limit: 0,
      where: { id: { in: ids } },
      select: { stage: true, _status: true, needsChanges: true },
    })
    .catch(() => null);
  const byId = new Map<number, any>(
    ((found?.docs ?? []) as any[]).map((row) => [Number(row.id), row]),
  );
  let removed = 0;
  for (const app of list) {
    const rows = changeIds(app.changes)
      .map((id) => byId.get(id))
      .filter(Boolean) as any[];
    // Пакет ещё чего-то ждёт, если хотя бы одна запись не в каноне.
    if (
      rows.some(
        (row) =>
          row._status !== "published" ||
          row.stage !== "canon" ||
          row.needsChanges === true,
      )
    )
      continue;
    await payload
      .delete({
        collection: "applications",
        id: app.id,
        overrideAccess: true,
        depth: 0,
      })
      .catch(() => null);
    removed += 1;
  }
  return removed;
}

let prunedOnce: Promise<number> | null = null;

/** То же, но не чаще одного раза за запуск сервера: вызывается из каркаса кабинета. */
export function pruneAppliedOnce(payload: Payload): Promise<number> {
  if (!prunedOnce) prunedOnce = pruneAppliedApplications(payload).catch(() => 0);
  return prunedOnce;
}
