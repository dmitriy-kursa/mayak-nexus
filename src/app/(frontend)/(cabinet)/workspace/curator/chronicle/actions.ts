"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { atLeast } from "@/access";
import { session } from "../../../../session";

const BACK = "/workspace/curator/chronicle";

const back = (key: "done" | "error", value: string) => `${BACK}?${key}=${value}`;

const text = (value: FormDataEntryValue | null, max: number) => {
  const raw = typeof value === "string" ? value.trim() : "";
  return raw ? raw.slice(0, max) : null;
};

/**
 * Правка хронологии Куратором: внутримировая дата, эпоха, порядок и сама
 * отметка «событие летописи». Права проверяет Payload (overrideAccess: false) —
 * обновить можно только каноническое событие своего мира.
 */
export async function saveChronicleEntry(formData: FormData) {
  const { payload, user } = await session();
  if (!user) redirect(`/login?next=${BACK}`);
  if (!atLeast(user, "curator")) redirect(back("error", "rights"));

  const id = Number(formData.get("id"));
  const stamp = String(formData.get("stamp") ?? "");
  const era = text(formData.get("era"), 80);
  const inWorldDate = text(formData.get("inWorldDate"), 160);
  const rawOrder = String(formData.get("order") ?? "")
    .trim()
    .replace(",", ".");
  const inWorldOrder = rawOrder === "" ? null : Number(rawOrder);
  const inChronicle = formData.get("inChronicle") === "on";

  if (!Number.isSafeInteger(id) || id <= 0 || !stamp)
    redirect(back("error", "invalid"));
  if (
    inWorldOrder !== null &&
    (!Number.isFinite(inWorldOrder) || Math.abs(inWorldOrder) > 1e9)
  )
    redirect(back("error", "invalid"));

  let saved = true;
  try {
    const entity = await payload.findByID({
      collection: "entities",
      id,
      user,
      overrideAccess: false,
      draft: false,
      depth: 0,
      select: { type: true, stage: true, updatedAt: true, proposalFor: true },
    });
    // Летопись собирается только из канонических событий; метка времени
    // защищает от записи поверх чужой правки.
    if (
      !entity ||
      entity.type !== "event" ||
      entity.stage !== "canon" ||
      entity.proposalFor ||
      entity.updatedAt !== stamp
    )
      throw new Error("stale");

    await payload.update({
      collection: "entities",
      id,
      user,
      overrideAccess: false,
      draft: false,
      overrideLock: false,
      depth: 0,
      context: { chronicleStamp: stamp },
      data: { era, inWorldDate, inWorldOrder, inChronicle },
    });
  } catch {
    saved = false;
  }

  revalidatePath(BACK);
  revalidatePath("/workspace/curator");
  revalidatePath("/worlds");
  redirect(saved ? back("done", "saved") : back("error", "denied"));
}
