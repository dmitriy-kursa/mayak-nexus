import { redirect } from "next/navigation";
import type { ReactNode } from "react";
import { atLeast } from "@/access";
import { session } from "../session";
import { pendingApprovals, queueCounts } from "@/lib/cabinetCounts";
import { duty, includesUser } from "./workspace/team";
import { CabinetNav } from "./_ui/CabinetNav";
import c from "./cabinet.module.css";

export const dynamic = "force-dynamic";

/** Общий каркас кабинета: одна боковая панель и счётчики для всех разделов. */
export default async function CabinetLayout({
  children,
}: {
  children: ReactNode;
}) {
  const { payload, user } = await session();
  if (!user) redirect("/login?next=/workspace");

  const admin = atLeast(user, "admin");
  const gm = atLeast(user, "gm");
  const curator = atLeast(user, "curator");

  const worldsRes = await payload
    .find({
      collection: "worlds",
      depth: 0,
      overrideAccess: true,
      draft: false,
      pagination: false,
      limit: 0,
      sort: "name",
      where: { _status: { equals: "published" } },
      select: {
        name: true,
        slug: true,
        curators: true,
        masters: true,
        closedAccess: true,
      },
    })
    .catch(() => null);
  const allWorlds = (worldsRes?.docs ?? []).map((w: any) => ({
    ...w,
    job: duty(user, w),
  }));
  const worlds = allWorlds.filter(
    (w: any) => w.job || includesUser(w.closedAccess, user.id),
  );
  const curates = admin
    ? worlds
    : worlds.filter((w: any) => w.job === "Куратор");
  const curateIds = curates.map((w: any) => w.id);
  // Согласования: Администратор и Хранитель видят все опубликованные миры,
  // Куратор — только миры, где он назначен Куратором (как на /workspace/approvals).
  const approvalWorldIds = admin
    ? worlds.map((w: any) => w.id)
    : worlds
        .filter((w: any) => includesUser(w.curators, user.id))
        .map((w: any) => w.id);

  const queuePromise: Promise<number | null> =
    curator && curateIds.length
      ? queueCounts(payload, user, curateIds)
          .then((r) => r.single + r.bundles)
          .catch(() => null)
      : Promise.resolve(0);

  const [materials, received, applications, approvalsRaw, queueRaw] =
    await Promise.all([
      gm
        ? payload
            .find({
              collection: "entities",
              user,
              overrideAccess: false,
              draft: true,
              depth: 0,
              limit: 1,
              where: { author: { equals: user.id } },
              select: { stage: true },
            })
            .then((r) => r.totalDocs)
            .catch(() => null)
        : Promise.resolve(0),
      payload
        .find({
          collection: "grants",
          user,
          overrideAccess: false,
          depth: 0,
          limit: 1,
          where: {
            and: [
              { user: { equals: user.id } },
              { revoked: { not_equals: true } },
            ],
          },
          select: { revoked: true },
        })
        .then((r) => r.totalDocs)
        .catch(() => null),
      gm
        ? payload
            .find({
              collection: "applications",
              user,
              overrideAccess: false,
              draft: false,
              depth: 0,
              limit: 1,
              where: {
                and: [
                  { author: { equals: user.id } },
                  {
                    or: [
                      { submittedAt: { equals: null } },
                      { needsChanges: { equals: true } },
                    ],
                  },
                ],
              },
              select: { stage: true },
            })
            .then((r) => r.totalDocs)
            .catch(() => null)
        : Promise.resolve(0),
      curator && approvalWorldIds.length
        ? pendingApprovals(payload, user, approvalWorldIds).catch(() => null)
        : Promise.resolve(0),
      queuePromise,
    ]);

  // Если список миров не загрузился, происхождение счётчиков очереди неизвестно:
  // не показываем ложный ноль.
  const queue = worldsRes === null ? null : queueRaw;
  const approvals = worldsRes === null ? null : approvalsRaw;
  // Центр решений: те же задачи, что в очереди и согласованиях, одним числом.
  const decisions =
    worldsRes === null
      ? null
      : queue === null || approvals === null
        ? null
        : queue + approvals;

  return (
    <div className={c.frame}>
      <CabinetNav
        role={user.role ?? "initiate"}
        counts={{
          worlds: worldsRes === null ? null : worlds.length,
          materials,
          received,
          queue,
          applications,
          approvals,
          decisions,
        }}
      />
      <div className={c.col}>{children}</div>
    </div>
  );
}
