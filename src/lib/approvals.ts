import type { Payload } from "payload";
import type { User } from "@/payload-types";
import { atLeast } from "@/access";

/**
 * Масштаб события (v0.6.0).
 *
 * Масштаб определяет порядок согласования, но сам по себе не задаёт видимость:
 *  - `world`      — внутримировое: Куратор своего мира канонизирует сразу;
 *  - `crossworld` — межмировое: Куратор мира одобряет запись, затем её
 *                   согласуют Кураторы затронутых миров, а утверждает
 *                   Администратор или Хранитель;
 *  - `multiverse` — мультивселенское: Куратор мира одобряет запись, утверждает
 *                   только Хранитель.
 */
export type EntityScope = "world" | "crossworld" | "multiverse";

export const scopeLabels: Record<EntityScope, string> = {
  world: "Внутримировое",
  crossworld: "Межмировое",
  multiverse: "Мультивселенское",
};

export const scopeOptions: { value: EntityScope; label: string }[] = [
  { value: "world", label: scopeLabels.world },
  { value: "crossworld", label: scopeLabels.crossworld },
  { value: "multiverse", label: scopeLabels.multiverse },
];

/** Комментарий к согласованию: короткий, без разметки. */
export const cleanNote = (value: unknown) =>
  String(value ?? "")
    .trim()
    .replace(/\s+/g, " ")
    .slice(0, 2000);

/** Масштаб записи. Старое поле `affectsWorlds` читается как «межмировое». */
export function entityScope(entity: any): EntityScope {
  const raw = String(entity?.scope ?? "");
  if (raw === "crossworld" || raw === "multiverse") return raw;
  return entity?.affectsWorlds === true ? "crossworld" : "world";
}

/** ID связи, пришедшей числом или документом. */
export const refId = (value: unknown): number | null => {
  const id = Number(
    typeof value === "object" && value ? (value as { id?: unknown }).id : value,
  );
  return Number.isSafeInteger(id) && id > 0 ? id : null;
};

/** Затронутые миры записи, приведённые к числам. */
export function affectedWorldIds(entity: any): number[] {
  const raw: unknown[] = Array.isArray(entity?.affectedWorlds)
    ? entity.affectedWorlds
    : [];
  const ids: number[] = [];
  for (const item of raw) {
    const id = refId(item);
    if (id !== null && !ids.includes(id)) ids.push(id);
  }
  return ids;
}

/** Затронутые миры, которые нужно согласовать: все, кроме домашнего мира записи. */
export function targetWorldIds(entity: any): number[] {
  const home = refId(entity?.world);
  return affectedWorldIds(entity).filter((id) => id !== home);
}

export const approvalDecisionLabels: Record<string, string> = {
  pending: "Ждёт согласования",
  agreed: "Согласовано",
  returned: "Возвращено на доработку",
};

export type ApprovalSummary = {
  total: number;
  agreed: number;
  pending: number;
  returned: number;
  /** Все затронутые миры согласовали — можно утверждать. */
  ready: boolean;
};

/** Сводка по согласованиям записи. */
export function summarizeApprovals(
  rows: { decision?: string | null }[],
): ApprovalSummary {
  const total = rows.length;
  const agreed = rows.filter((r) => r.decision === "agreed").length;
  const returned = rows.filter((r) => r.decision === "returned").length;
  const pending = rows.filter(
    (r) => !r.decision || r.decision === "pending",
  ).length;
  return { total, agreed, pending, returned, ready: total > 0 && agreed === total };
}

/** Согласования записи (служебное чтение — доступ проверяет вызывающий код). */
export async function approvalsOf(
  payload: Payload,
  entityId: number,
): Promise<any[]> {
  const res = await payload.find({
    collection: "approvals",
    overrideAccess: true,
    draft: false,
    depth: 0,
    pagination: false,
    limit: 0,
    sort: "createdAt",
    where: { entity: { equals: entityId } },
  });
  return res.docs;
}

/** Убрать согласования записи: при возврате на доработку и перед новой волной. */
export async function clearApprovals(payload: Payload, entityId: number) {
  await payload
    .delete({
      collection: "approvals",
      overrideAccess: true,
      where: { entity: { equals: entityId } },
    })
    .catch(() => null);
}

/**
 * Открыть согласования: запись одобрена Куратором своего мира и ждёт ответа
 * Кураторов затронутых миров. Прежние согласования записи заменяются.
 */
export async function openApprovals(payload: Payload, entity: any) {
  const entityId = refId(entity?.id);
  if (!entityId) return;
  await clearApprovals(payload, entityId);
  const home = refId(entity.world);
  for (const worldId of targetWorldIds(entity)) {
    await payload
      .create({
        collection: "approvals",
        overrideAccess: true,
        draft: false,
        depth: 0,
        data: {
          entity: entityId,
          world: worldId,
          homeWorld: home ?? undefined,
          author: refId(entity.author) ?? undefined,
          decision: "pending",
        } as any,
      })
      .catch(() => null);
  }
}

/** Пользователь курирует мир? Администратор и Хранитель — любой мир. */
async function curatesWorld(
  payload: Payload,
  user: User,
  worldId: number | null,
): Promise<boolean> {
  if (atLeast(user, "admin")) return true;
  if (!atLeast(user, "curator") || !worldId) return false;
  const res = await payload.find({
    collection: "worlds",
    overrideAccess: true,
    draft: false,
    depth: 0,
    limit: 1,
    pagination: false,
    where: {
      and: [{ id: { equals: worldId } }, { curators: { in: [user.id] } }],
    },
    select: { name: true },
  });
  return res.totalDocs > 0;
}

export type ApprovalOutcome = "ok" | "invalid" | "denied";

/**
 * Решение Куратора затронутого мира по согласованию.
 *  - «Согласовать»: если согласны все затронутые миры, в историю записи
 *    добавляется отметка; дальше запись ждёт Администратора или Хранителя.
 *  - «Вернуть на доработку»: запись возвращается автору (`needsChanges`, стадия
 *    «Заявка»), остальные согласования снимаются.
 */
export async function decideApproval(
  payload: Payload,
  user: User,
  approvalId: number,
  agree: boolean,
  rawNote: unknown,
): Promise<ApprovalOutcome> {
  if (!Number.isSafeInteger(approvalId) || approvalId <= 0) return "invalid";
  const approval = await payload
    .findByID({
      collection: "approvals",
      overrideAccess: true,
      draft: false,
      depth: 0,
      id: approvalId,
    })
    .catch(() => null);
  if (!approval) return "denied";
  const worldId = refId(approval.world);
  if (!(await curatesWorld(payload, user, worldId))) return "denied";
  const note = cleanNote(rawNote);
  if (!agree && !note) return "invalid";
  if (approval.decision === "returned") return "invalid";

  await payload.update({
    collection: "approvals",
    overrideAccess: true,
    draft: false,
    depth: 0,
    id: approvalId,
    data: {
      decision: agree ? "agreed" : "returned",
      note: note || null,
      decidedBy: user.id,
      decidedAt: new Date().toISOString(),
    } as any,
  });

  const entityId = refId(approval.entity);
  if (!entityId) return "ok";
  const entity = await payload
    .findByID({
      collection: "entities",
      overrideAccess: true,
      draft: false,
      depth: 0,
      id: entityId,
    })
    .catch(() => null);
  if (!entity) return "ok";

  if (!agree) {
    // Запись уходит автору; остальные согласования этой волны больше не нужны.
    await payload.delete({
      collection: "approvals",
      overrideAccess: true,
      where: {
        and: [
          { entity: { equals: entityId } },
          { id: { not_equals: approvalId } },
        ],
      },
    });
    await payload.update({
      collection: "entities",
      overrideAccess: true,
      draft: false,
      depth: 0,
      id: entityId,
      // Хук записи проверяет права по req.user: без него служебное обновление отклоняется.
      user,
      context: { approvalReturn: true, reason: note },
      data: {} as any,
    });
    return "ok";
  }

  const rows = await approvalsOf(payload, entityId);
  if (rows.length && rows.every((row) => row.decision === "agreed")) {
    await payload.update({
      collection: "entities",
      overrideAccess: true,
      draft: false,
      depth: 0,
      id: entityId,
      user,
      context: {
        approvalLog: "Все затронутые миры согласовали изменения.",
      },
      data: {} as any,
    });
  }
  return "ok";
}

/** Кто утверждает межмировую или мультивселенскую запись. */
export function canConfirm(entity: any, user: any): boolean {
  const scope = entityScope(entity);
  if (scope === "world") return true;
  if (scope === "multiverse") return atLeast(user, "lorekeeper");
  return atLeast(user, "admin");
}

/**
 * Межмировые персонажи и артефакты (v0.6.1): запись, которую мир согласовал, показывается
 * в его энциклопедии как гость из другого мира — с пометкой «Из мира …» и ссылкой на запись.
 */
export const guestTypes = ["character", "artifact"] as const;

/** ID записей, согласованных этим миром (решение «Согласовано»). */
export async function agreedEntityIds(
  payload: Payload,
  worldId: number | string,
): Promise<number[]> {
  const res = await payload
    .find({
      collection: "approvals",
      overrideAccess: true,
      draft: false,
      depth: 0,
      limit: 0,
      pagination: false,
      where: {
        and: [
          { world: { equals: worldId } },
          { decision: { equals: "agreed" } },
        ],
      },
      select: { entity: true },
    })
    .catch(() => null);
  const ids: number[] = [];
  for (const row of res?.docs ?? []) {
    const id = refId((row as { entity?: unknown }).entity);
    if (id !== null && !ids.includes(id)) ids.push(id);
  }
  return ids;
}

