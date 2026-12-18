"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { atLeast } from "@/access";
import { session } from "../../session";

function returnPath(value: FormDataEntryValue | null) {
  const path = typeof value === "string" ? value : "";
  return /^\/(review|workspace\/curator)(\?[^\s#]*)?$/.test(path)
    ? path
    : "/review";
}

function withParam(path: string, key: string, value: string) {
  const [target, search = ""] = path.split("?");
  const params = new URLSearchParams(search);
  params.delete("done");
  params.delete("error");
  params.set(key, value);
  return `${target}?${params}`;
}

export async function decide(formData: FormData) {
  const id = Number(formData.get("id"));
  const revision = formData.get("intent") === "return";
  const reason = String(formData.get("reason") ?? "").trim();
  const stage = "canon";
  const stamp = String(formData.get("stamp") ?? "");
  const back = returnPath(formData.get("back"));
  const { payload, user } = await session();

  if (!user) redirect("/login?next=/review");
  if (!atLeast(user, "curator")) redirect(withParam(back, "error", "rights"));
  if (
    !Number.isSafeInteger(id) ||
    id <= 0 ||
    !stamp ||
    (revision && (!reason || reason.length > 2000))
  )
    redirect(withParam(back, "error", "invalid"));

  let saved = true;
  try {
    // overrideAccess: false — решение принимает сам Payload по правам куратора мира.
    await payload.update({
      collection: "entities",
      id,
      user,
      overrideAccess: false,
      draft: false,
      overrideLock: false,
      context: { queueStamp: stamp, revision, reason },
      data: { stage },
    });
  } catch {
    saved = false;
  }

  revalidatePath("/review");
  revalidatePath("/workspace/curator");
  revalidatePath("/worlds");
  redirect(
    saved
      ? withParam(back, "done", revision ? "returned" : stage)
      : withParam(back, "error", "denied"),
  );
}
