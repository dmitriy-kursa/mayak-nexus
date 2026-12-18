"use server";
import { session } from "../../session";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { atLeast } from "@/access";
import { teamHref } from "@/lib/cabinet";
import { duty } from "./team";

export async function saveTeam(form: FormData) {
  const { payload, user } = await session();
  if (!user || !atLeast(user, "curator")) redirect("/workspace");
  const id = Number(form.get("world"));
  if (!Number.isSafeInteger(id) || id < 1) redirect("/workspace");
  const back = `/workspace?team=${id}`;
  let result = "failed";
  try {
    const world = await payload.findByID({
      collection: "worlds",
      id,
      depth: 0,
      user,
      overrideAccess: false,
      draft: false,
      select: { curators: true, masters: true, updatedAt: true, _status: true },
    });
    const role = duty(user, world);
    if (
      !role ||
      role === "Мастер" ||
      world._status !== "published" ||
      world.updatedAt !== form.get("stamp")
    )
      throw Error();
    const ids = [...new Set(form.getAll("member").map(Number))];
    if (ids.some((x) => !Number.isSafeInteger(x) || x <= 0)) throw Error();
    if (ids.length) {
      const candidates = await payload.find({
        collection: "users",
        overrideAccess: true,
        depth: 0,
        select: { role: true },
        where: {
          and: [{ role: { in: ["gm", "curator"] } }, { id: { in: ids } }],
        },
        pagination: false,
        limit: 0,
      });
      if (candidates.docs.length !== ids.length) throw Error();
    }
    await payload.update({
      collection: "worlds",
      id,
      user,
      overrideAccess: false,
      overrideLock: false,
      depth: 0,
      draft: false,
      context: { teamStamp: world.updatedAt },
      data: { masters: ids, _status: "published" },
    });
    result = "saved";
  } catch {
    result = "failed";
  }
  revalidatePath("/workspace");
  revalidatePath("/profile");
  redirect(`${back}&result=${result}#team`);
}
