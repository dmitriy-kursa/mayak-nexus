import type { Payload, Where } from "payload";
import { changeIds } from "./applications";

/**
 * Счётчики очереди и согласований для кабинета (UI-01).
 *
 * Один источник для боковой панели и рабочего стола, чтобы числа совпадали
 * с тем, что реально показано на `/review` и `/workspace/approvals`:
 *  - пакет заявок считается один раз и его строки не считаются отдельно;
 *  - возвращённые автору записи (`needsChanges`) в очередь не входят.
 */

export type QueueCounts = { single: number; bundles: number };

/** Очередь заявок: одиночные записи без строк пакетов и сами пакеты. */
export async function queueCounts(
  payload: Payload,
  worldIds: (number | string)[],
): Promise<QueueCounts> {
  if (!worldIds.length) return { single: 0, bundles: 0 };

  const bundles = await payload.find({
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
        { world: { in: worldIds } },
      ],
    } as Where,
    select: { changes: true },
  });

  const bundled: number[] = [];
  for (const row of bundles.docs as { changes?: unknown }[]) {
    for (const id of changeIds(row.changes)) {
      if (!bundled.includes(id)) bundled.push(id);
    }
  }

  const conditions: Where[] = [
    { _status: { equals: "published" } },
    { needsChanges: { equals: false } },
    { stage: { in: ["draft", "approved"] } },
    { world: { in: worldIds } },
  ];
  if (bundled.length) conditions.push({ id: { not_in: bundled } });

  const single = await payload.find({
    collection: "entities",
    overrideAccess: true,
    draft: false,
    depth: 0,
    limit: 1,
    pagination: false,
    where: { and: conditions },
  });

  return { single: single.totalDocs, bundles: bundles.docs.length };
}

/** Сколько согласований ждёт ответа Куратора в указанных мирах. */
export async function pendingApprovals(
  payload: Payload,
  worldIds: (number | string)[],
): Promise<number> {
  if (!worldIds.length) return 0;
  const res = await payload.find({
    collection: "approvals",
    overrideAccess: true,
    draft: false,
    depth: 0,
    limit: 1,
    pagination: false,
    where: {
      and: [
        { decision: { equals: "pending" } },
        { world: { in: worldIds } },
      ],
    } as Where,
    select: { decision: true },
  });
  return res.totalDocs;
}
