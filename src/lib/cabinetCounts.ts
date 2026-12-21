import type { Payload, Where } from "payload";
import type { User } from "@/payload-types";
import { changeIds } from "./applications";

/**
 * Решения, ожидающие ответа Куратора (UI-02).
 *
 * Один источник условий и чисел для боковой панели, рабочего стола, «Сводки
 * миров» и «Центра решений»: счётчики совпадают с тем, что реально показано
 * на `/review` и `/workspace/approvals`.
 *  - пакет заявок считается один раз, его строки не попадают в одиночную очередь;
 *  - возвращённые автору записи (`needsChanges`) в очередь не входят;
 *  - согласования — только с решением `pending`.
 */

export type QueueCounts = { single: number; bundles: number };

/** Условия пакетов заявок, ожидающих решения. */
const bundleWhere = (worldIds: (number | string)[]): Where =>
  ({
    and: [
      { submittedAt: { not_equals: null } },
      { needsChanges: { not_equals: true } },
      { stage: { in: ["draft", "approved"] } },
      { world: { in: worldIds } },
    ],
  }) as Where;

/** Условия одиночной очереди: записи вне пакетов и не возвращённые автору. */
const singleWhere = (
  worldIds: (number | string)[],
  bundled: number[],
): Where => {
  const conditions: Where[] = [
    { _status: { equals: "published" } },
    { needsChanges: { equals: false } },
    { stage: { in: ["draft", "approved"] } },
    { world: { in: worldIds } },
  ];
  if (bundled.length) conditions.push({ id: { not_in: bundled } });
  return { and: conditions } as Where;
};

/** Условия согласований, ожидающих ответа. */
const approvalWhere = (worldIds: (number | string)[]): Where =>
  ({
    and: [{ decision: { equals: "pending" } }, { world: { in: worldIds } }],
  }) as Where;

/** ID записей, которые уже входят в пакеты заявок (без повторов). */
const bundledIds = (rows: { changes?: unknown }[]): number[] => [
  ...new Set(rows.flatMap((row) => changeIds(row.changes))),
];

/** Пакеты заявок, ожидающие решения. */
const findBundles = (
  payload: Payload,
  user: User,
  worldIds: (number | string)[],
) =>
  payload.find({
    collection: "applications",
    user,
    overrideAccess: false,
    draft: false,
    depth: 0,
    pagination: false,
    limit: 0,
    sort: "-submittedAt",
    where: bundleWhere(worldIds),
    select: {
      title: true,
      stage: true,
      world: true,
      author: true,
      changes: true,
      submittedAt: true,
    },
  });

/** Очередь заявок: одиночные записи без строк пакетов и сами пакеты. */
export async function queueCounts(
  payload: Payload,
  user: User,
  worldIds: (number | string)[],
): Promise<QueueCounts> {
  if (!worldIds.length) return { single: 0, bundles: 0 };

  const bundles = await findBundles(payload, user, worldIds);
  const bundled = bundledIds(bundles.docs as { changes?: unknown }[]);

  // limit: 0 при pagination: false — иначе Payload вернёт totalDocs, равный
  // длине усечённой выборки, и счётчик «1» соврёт при нескольких записях.
  const single = await payload.find({
    collection: "entities",
    user,
    overrideAccess: false,
    draft: false,
    depth: 0,
    limit: 0,
    pagination: false,
    where: singleWhere(worldIds, bundled),
    select: { stage: true },
  });

  return { single: single.totalDocs, bundles: bundles.docs.length };
}

/** Сколько согласований ждёт ответа Куратора в указанных мирах. */
export async function pendingApprovals(
  payload: Payload,
  user: User,
  worldIds: (number | string)[],
): Promise<number> {
  if (!worldIds.length) return 0;
  const res = await payload.find({
    collection: "approvals",
    user,
    overrideAccess: false,
    draft: false,
    depth: 0,
    limit: 0,
    pagination: false,
    where: approvalWhere(worldIds),
    select: { decision: true },
  });
  return res.totalDocs;
}

export type DecisionLists = {
  single: any[];
  bundles: any[];
  approvals: any[];
};

/** Списки решений, ожидающих ответа: те же условия, что у очереди и согласований. */
export async function decisionLists(
  payload: Payload,
  user: User,
  worldIds: (number | string)[],
): Promise<DecisionLists> {
  if (!worldIds.length) return { single: [], bundles: [], approvals: [] };

  const bundles = await findBundles(payload, user, worldIds);
  const bundled = bundledIds(bundles.docs as { changes?: unknown }[]);

  const [single, approvals] = await Promise.all([
    payload.find({
      collection: "entities",
      user,
      overrideAccess: false,
      draft: false,
      depth: 0,
      pagination: false,
      limit: 0,
      sort: "-createdAt",
      where: singleWhere(worldIds, bundled),
      select: {
        name: true,
        type: true,
        stage: true,
        code: true,
        affectsWorlds: true,
        author: true,
        world: true,
        updatedAt: true,
      },
    }),
    payload.find({
      collection: "approvals",
      user,
      overrideAccess: false,
      draft: false,
      depth: 0,
      pagination: false,
      limit: 0,
      sort: "createdAt",
      where: approvalWhere(worldIds),
      select: { decision: true, world: true, entity: true },
    }),
  ]);

  return {
    single: single.docs,
    bundles: bundles.docs,
    approvals: approvals.docs,
  };
}
