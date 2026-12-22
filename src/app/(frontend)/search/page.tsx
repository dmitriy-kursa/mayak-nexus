import { searchRecords } from "@/lib/search";
import { session } from "../session";
import { SearchPanel } from "./SearchPanel";
import s from "./search.module.css";

export const metadata = {
  title: "Поиск по архиву · Маяк Междумирье",
  robots: { index: false },
};
export const dynamic = "force-dynamic";

export default async function SearchPage({
  searchParams,
}: {
  searchParams: Promise<{
    q?: string;
    scope?: string;
    world?: string;
    type?: string;
    page?: string;
  }>;
}) {
  const query = await searchParams;
  const { payload, user } = await session();
  const worldSlug = typeof query.world === "string" ? query.world.slice(0, 80) : "";
  const page =
    typeof query.page === "string" && /^[1-9]\d{0,3}$/.test(query.page)
      ? Number(query.page)
      : 1;
  const scope = query.scope === "world" && worldSlug ? "world" : "all";
  const result = await searchRecords(payload, user, {
    q: query.q ?? "",
    scope,
    worldSlug: worldSlug || undefined,
    type: query.type,
    page,
  });

  return (
    <main className={s.main}>
      <div className={s.crumb}>
        <a href="/">Главная</a> / Поиск
      </div>
      <h1 className={s.title}>Поиск по архиву</h1>
      <SearchPanel
        result={result}
        action="/search"
        world={
          result.world
            ? { slug: result.world.slug, name: result.world.name }
            : null
        }
      />
    </main>
  );
}
