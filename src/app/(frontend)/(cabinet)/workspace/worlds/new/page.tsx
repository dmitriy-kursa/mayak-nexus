import { notFound, redirect } from "next/navigation";
import { atLeast } from "@/access";
import { CABINET } from "@/lib/cabinet";
import { session } from "../../../../session";
import { Crumbs, PageHead } from "../../../_ui/parts";
import { WorldForm, type WorldUser } from "./WorldForm";
import c from "../../../cabinet.module.css";
// Стили формы — те же, что у редактора записей (привязаны к классу .main).
import desk from "../../materials/desk.module.css";

export const dynamic = "force-dynamic";
export const metadata = {
  title: "Новый мир · Маяк Междумирье",
  robots: { index: false },
};

/**
 * Создание мира из кабинета. Доступно Администратору и Хранителю — тем же ролям, что создают
 * миры в админ-панели. После создания — переход в «Мои миры».
 */
export default async function NewWorldPage() {
  const { payload, user } = await session();
  if (!user) redirect(`/login?next=${CABINET.worldNew}`);
  const keeper = user.role === "lorekeeper";
  if (!atLeast(user, "admin") && !keeper) notFound();

  const found = await payload
    .find({
      collection: "users",
      user,
      overrideAccess: false,
      depth: 0,
      limit: 300,
      pagination: false,
      sort: "displayName",
      select: { displayName: true, role: true },
    })
    .catch(() => null);
  const users: WorldUser[] = (found?.docs ?? []).map((row: any) => ({
    id: Number(row.id),
    name: String(row.displayName ?? `Пользователь №${row.id}`),
    role: String(row.role ?? "initiate"),
  }));

  return (
    <main className={desk.main}>
      <Crumbs />
      <PageHead
        title="Новый мир"
        lead="Мир публикуется сразу и появляется в «Моих мирах». Поля те же, что в админ-панели."
        actions={
          <a className={c.btnGhost} href={CABINET.worlds}>
            ← К моим мирам
          </a>
        }
      />
      <WorldForm users={users} keeper={keeper} />
    </main>
  );
}
