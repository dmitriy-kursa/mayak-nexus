import { redirect } from "next/navigation";
import type { ReactNode } from "react";
import { atLeast } from "@/access";
import { session } from "../session";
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

  const { docs } = await payload.find({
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
  });
  const worlds = docs
    .map((w) => ({ ...w, job: duty(user, w) }))
    .filter((w) => w.job || includesUser(w.closedAccess, user.id));
  const curates = admin ? worlds : worlds.filter((w) => w.job === "Куратор");
  // Согласования (v0.6.0): Куратор отвечает только за миры, где он Куратор.
  const curatedIds = worlds
    .filter((w) => includesUser(w.curators, user.id))
    .map((w) => w.id);

  const [materials, received, queue, applications, approvals] = await Promise.all([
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
      : 0,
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
      .then((r) => r.totalDocs),
    curator && curates.length
      ? payload
          .find({
            collection: "entities",
            user,
            overrideAccess: false,
            draft: false,
            depth: 0,
            limit: 1,
            where: {
              and: [
                { _status: { equals: "published" } },
                { needsChanges: { equals: false } },
                { stage: { in: ["draft", "approved"] } },
                { world: { in: curates.map((w) => w.id) } },
              ],
            },
            select: { stage: true },
          })
          .then((r) => r.totalDocs)
      : 0,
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
      : 0,
    curator && curatedIds.length
      ? payload
          .find({
            collection: "approvals",
            user,
            overrideAccess: false,
            draft: false,
            depth: 0,
            limit: 1,
            where: {
              and: [
                { decision: { equals: "pending" } },
                { world: { in: curatedIds } },
              ],
            },
            select: { decision: true },
          })
          .then((r) => r.totalDocs)
      : 0,
  ]);

  return (
    <div className={c.frame}>
      <CabinetNav
        role={user.role ?? "initiate"}
        counts={{
          worlds: worlds.length,
          materials,
          received,
          queue,
          applications,
          approvals,
        }}
      />
      <div className={c.col}>{children}</div>
    </div>
  );
}
