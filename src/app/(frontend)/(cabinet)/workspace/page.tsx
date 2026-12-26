import { redirect } from "next/navigation";
import { atLeast } from "@/access";
import { CABINET } from "@/lib/cabinet";
import { session } from "../../session";

export const dynamic = "force-dynamic";

/**
 * Рабочий стол убран (решение владельца): кабинет начинается с дела,
 * а не с витрины счётчиков. Ведущий попадает в «Мои заявки»,
 * остальные — в «Мои миры».
 */
export default async function WorkspaceEntry() {
  const { user } = await session();
  if (!user) redirect("/login?next=/workspace");
  if (atLeast(user, "admin")) redirect(CABINET.manage);
  redirect(atLeast(user, "gm") ? CABINET.materials : CABINET.worlds);
}
