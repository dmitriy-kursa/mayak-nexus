"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { atLeast } from "@/access";
import { submitBundle } from "@/lib/applications";
import { session } from "../../../session";

const PAGE = "/workspace/applications";
const back = (key: "done" | "error", value: string) => `${PAGE}?${key}=${value}`;

function errorCode(error: unknown, fallback = "denied") {
  const status = (error as { status?: number } | undefined)?.status;
  if (status === 401 || status === 403) return "rights";
  if (status === 400) return "invalid";
  return fallback;
}

/** Новый пакет заявок: название, пояснение и несколько своих черновиков. */
export async function createApplication(formData: FormData) {
  const { payload, user } = await session();
  if (!user) redirect("/login?next=/workspace/applications");
  if (!atLeast(user, "gm")) redirect(back("error", "rights"));

  const world = Number(formData.get("world"));
  const title = String(formData.get("title") ?? "")
    .trim()
    .slice(0, 200);
  const note = String(formData.get("note") ?? "")
    .trim()
    .slice(0, 2000);
  const changes = [
    ...new Set(
      formData
        .getAll("changes")
        .map((value) => Number(value))
        .filter((id) => Number.isSafeInteger(id) && id > 0),
    ),
  ];

  if (!Number.isSafeInteger(world) || world < 1 || !title || !changes.length)
    redirect(back("error", "invalid"));

  let error = "";
  try {
    await payload.create({
      collection: "applications",
      user,
      overrideAccess: false,
      data: { title, note: note || null, world, changes } as any,
    });
  } catch (e) {
    error = errorCode(e);
  }
  if (error) redirect(back("error", error));

  revalidatePath(PAGE);
  revalidatePath("/workspace");
  redirect(back("done", "created"));
}

/**
 * Отправка заявки Куратору: изменения публикуются (тем же путём, что
 * «Отправить на рассмотрение» у материала), затем заявка встаёт в очередь.
 */
export async function sendApplication(formData: FormData) {
  const { payload, user } = await session();
  if (!user) redirect("/login?next=/workspace/applications");

  const id = Number(formData.get("application"));
  if (!Number.isSafeInteger(id) || id < 1) redirect(back("error", "invalid"));

  let error = "";
  try {
    const outcome = await submitBundle(payload, user, id);
    if (outcome === "invalid") error = "invalid";
    if (outcome === "denied") error = "denied";
  } catch (e) {
    error = errorCode(e);
  }
  if (error) redirect(back("error", error));

  revalidatePath(PAGE);
  revalidatePath("/review");
  revalidatePath("/workspace");
  revalidatePath("/workspace/curator");
  redirect(back("done", "sent"));
}

/** Удаление заявки, пока она черновик или возвращена на доработку. */
export async function removeApplication(formData: FormData) {
  const { payload, user } = await session();
  if (!user) redirect("/login?next=/workspace/applications");

  const id = Number(formData.get("application"));
  if (!Number.isSafeInteger(id) || id < 1) redirect(back("error", "invalid"));

  let error = "";
  try {
    await payload.delete({
      collection: "applications",
      id,
      user,
      overrideAccess: false,
    });
  } catch (e) {
    error = errorCode(e);
  }
  if (error) redirect(back("error", error));

  revalidatePath(PAGE);
  revalidatePath("/workspace");
  redirect(back("done", "removed"));
}
