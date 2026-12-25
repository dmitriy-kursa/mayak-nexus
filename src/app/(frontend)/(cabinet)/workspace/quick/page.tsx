import { redirect } from "next/navigation";
import { CABINET } from "@/lib/cabinet";

export const dynamic = "force-dynamic";

/** Старый адрес «Быстрой заявки»: её поля переехали в единую форму заявки. */
export default async function QuickRedirect({
  searchParams,
}: {
  searchParams: Promise<{ world?: string }>;
}) {
  const q = await searchParams;
  const world = /^[1-9]\d{0,6}$/.test(String(q.world ?? ""))
    ? String(q.world)
    : "";
  redirect(world ? `${CABINET.create}?world=${world}` : CABINET.create);
}
