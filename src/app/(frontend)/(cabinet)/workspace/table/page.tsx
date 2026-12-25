import { redirect } from "next/navigation";
import { CABINET } from "@/lib/cabinet";

export const dynamic = "force-dynamic";

/** «Стол мастера» убран: заметки после игры ведутся в заявке, справка — в энциклопедии. */
export default function TableRedirect() {
  redirect(CABINET.desk);
}
