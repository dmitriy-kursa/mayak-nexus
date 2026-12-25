import { redirect } from "next/navigation";
import { CABINET } from "@/lib/cabinet";

export const dynamic = "force-dynamic";

/** Старый адрес «Пакетов заявок»: заявки с несколькими изменениями теперь живут в «Моих заявках». */
export default function ApplicationsRedirect() {
  redirect(CABINET.materials);
}
