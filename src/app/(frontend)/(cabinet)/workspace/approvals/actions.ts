"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { atLeast } from "@/access";
import { decideApproval } from "@/lib/approvals";
import { session } from "../../../session";

/**
 * Ответ Куратора затронутого мира по согласованию (v0.6.0):
 * «Согласовать» или «Вернуть на доработку» с комментарием.
 */
export async function answer(formData: FormData) {
  const approval = Number(formData.get("approval") ?? 0);
  const agree = formData.get("intent") !== "return";
  const note = String(formData.get("note") ?? "");
  const { payload, user } = await session();
  if (!user) redirect("/login?next=/workspace/approvals");
  if (!atLeast(user, "curator")) redirect("/workspace/approvals?error=rights");

  const outcome = await decideApproval(
    payload,
    user,
    approval,
    agree,
    note,
  ).catch(() => "denied" as const);

  revalidatePath("/workspace/approvals");
  revalidatePath("/review");
  revalidatePath("/workspace/curator");
  revalidatePath("/worlds");
  redirect(
    outcome === "ok"
      ? `/workspace/approvals?done=${agree ? "agreed" : "returned"}`
      : `/workspace/approvals?error=${outcome === "invalid" ? "invalid" : outcome === "canon" ? "canon" : "denied"}`,
  );
}
