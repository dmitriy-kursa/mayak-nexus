"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { atLeast } from "@/access";
import { decideApplication, inBundle } from "@/lib/applications";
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
  const bundleId = Number(formData.get("application") ?? 0);
  const id = Number(formData.get("id") ?? 0);
  const revision = formData.get("intent") === "return";
  const reason = String(formData.get("reason") ?? "").trim();
  const stamp = String(formData.get("stamp") ?? "");
  const back = returnPath(formData.get("back"));
  const { payload, user } = await session();

  if (!user) redirect("/login?next=/review");
  if (!atLeast(user, "curator")) redirect(withParam(back, "error", "rights"));
  if (revision && (!reason || reason.length > 2000))
    redirect(withParam(back, "error", "invalid"));

  // Пакет заявок: решение принимается сразу по всем его заявкам.
  if (Number.isSafeInteger(bundleId) && bundleId > 0) {
    let outcome: "ok" | "invalid" | "denied" = "denied";
    try {
      outcome = await decideApplication(payload, user, bundleId, revision, reason);
    } catch {
      outcome = "denied";
    }
    revalidatePath("/review");
    revalidatePath("/workspace/curator");
    revalidatePath("/workspace/applications");
    revalidatePath("/worlds");
    redirect(
      outcome === "ok"
        ? withParam(back, "done", revision ? "bundle-returned" : "bundle-canon")
        : withParam(back, "error", outcome === "invalid" ? "invalid" : "denied"),
    );
  }

  if (!Number.isSafeInteger(id) || id <= 0 || !stamp)
    redirect(withParam(back, "error", "invalid"));
  // Запись из пакета заявок поодиночке не решается.
  if (await inBundle(payload, id)) redirect(withParam(back, "error", "bundle"));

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
      data: { stage: "canon" },
    });
  } catch {
    saved = false;
  }

  revalidatePath("/review");
  revalidatePath("/workspace/curator");
  revalidatePath("/worlds");
  redirect(
    saved
      ? withParam(back, "done", revision ? "returned" : "canon")
      : withParam(back, "error", "denied"),
  );
}
