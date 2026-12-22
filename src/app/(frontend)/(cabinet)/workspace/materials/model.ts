import type { Entity, User } from "@/payload-types";
import type { Payload } from "payload";
import { duty } from "../team";
export const path = "/workspace/materials";
export const labels = {
  draft: "Черновики",
  waiting: "На рассмотрении",
  revision: "На доработке",
  approved: "Одобрено",
  canon: "Канон",
};
export function state(e: Pick<Entity, "needsChanges" | "_status" | "stage">) {
  return e.needsChanges
    ? "revision"
    : e._status === "draft"
      ? "draft"
      : e.stage === "draft"
        ? "waiting"
        : e.stage;
}
export async function worldsFor(payload: Payload, user: User) {
  const { docs } = await payload.find({
    collection: "worlds",
    overrideAccess: true,
    depth: 0,
    pagination: false,
    limit: 0,
    sort: "name",
    where: { _status: { equals: "published" } },
    select: { name: true, slug: true, masters: true, curators: true },
  });
  return docs
    .map((w) => ({ id: w.id, name: w.name, slug: w.slug, job: duty(user, w) }))
    .filter((w) => w.job);
}
/** Канон этого мира, доступный автору: из него выбирают связанные записи в редакторе. */
export async function canonChoices(
  payload: Payload,
  user: User,
  world: number,
  except: number,
) {
  const { docs } = await payload.find({
    collection: "entities",
    user,
    overrideAccess: false,
    draft: false,
    depth: 0,
    limit: 200,
    sort: "name",
    where: {
      and: [
        { world: { equals: world } },
        { stage: { equals: "canon" } },
        { _status: { equals: "published" } },
        { proposalFor: { equals: null } },
        ...(except ? [{ id: { not_equals: except } }] : []),
      ],
    },
    select: { name: true, type: true },
  });
  return docs.map((doc) => ({
    id: doc.id,
    name: doc.name,
    type: doc.type ?? "",
  }));
}

export function plain(body: Entity["body"]) {
  if (!body) return "";
  const lines = [];
  for (const p of body.root.children) {
    if (
      p.type !== "paragraph" ||
      !Array.isArray(p.children) ||
      p.format ||
      p.indent
    )
      return null;
    let line = "";
    for (const n of p.children) {
      if (
        n.type !== "text" ||
        n.format ||
        n.style ||
        typeof n.text !== "string"
      )
        return null;
      line += n.text;
    }
    lines.push(line);
  }
  return lines.join("\n");
}
export function rich(text: string): NonNullable<Entity["body"]> {
  return {
    root: {
      type: "root",
      version: 1,
      direction: "ltr",
      indent: 0,
      format: "",
      children: text.split(/\r?\n/).map((t) => ({
        type: "paragraph",
        format: "",
        indent: 0,
        direction: "ltr",
        version: 1,
        children: t
          ? [
              {
                type: "text",
                version: 1,
                mode: "normal",
                text: t,
                format: 0,
                detail: 0,
                style: "",
              },
            ]
          : [],
      })),
    },
  };
}
