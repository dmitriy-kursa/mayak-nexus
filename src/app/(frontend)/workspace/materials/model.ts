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
