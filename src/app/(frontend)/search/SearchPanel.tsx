import type { SearchHit, SearchMatched, SearchResult, SearchScope } from "@/lib/search";
import { entityTypes } from "@/lib/entities";
import { markParts } from "@/lib/searchText";
import s from "./search.module.css";

const matchedLabels: Record<SearchMatched, string> = {
  name: "название",
  alias: "псевдоним",
  code: "код",
  tag: "метка",
  text: "текст",
};

function Highlight({ text, query }: { text: string; query: string }) {
  return (
    <>
      {markParts(text, query).map((part, index) =>
        part.hit ? <mark key={index}>{part.text}</mark> : <span key={index}>{part.text}</span>,
      )}
    </>
  );
}

function HitBody({ hit, query }: { hit: SearchHit; query: string }) {
  return (
    <>
      <span className={s.hitHead}>
        <span className={s.name}>
          <Highlight text={hit.name} query={query} />
        </span>
        {hit.code && (
          <span className={s.code}>
            <Highlight text={hit.code} query={query} />
          </span>
        )}
        {hit.worldName && (
          <span className={s.where}>
            {hit.guest ? `из мира ${hit.worldName}` : hit.worldName}
          </span>
        )}
      </span>
      {hit.summary && (
        <span className={s.snippet}>
          <Highlight text={hit.summary} query={query} />
        </span>
      )}
      <span className={s.badge}>совпадение: {matchedLabels[hit.matched]}</span>
    </>
  );
}

export type SearchPanelProps = {
  result: SearchResult;
  action: string;
  /** Скрытые поля формы — например `tab=search` на странице мира. */
  hidden?: Record<string, string>;
  /** Мир, внутри которого открыт поиск: на странице мира или в `/search?world=…`. */
  world?: { slug: string; name?: string | null } | null;
};

export function SearchPanel({ result, action, hidden, world }: SearchPanelProps) {
  const worldSlug = result.world?.slug ?? world?.slug ?? "";
  const activeScope: SearchScope =
    result.scope === "world" && result.world ? "world" : "all";

  const link = (
    changes: { q?: string; scope?: SearchScope; type?: string; page?: number } = {},
  ) => {
    const params = new URLSearchParams();
    for (const [key, value] of Object.entries(hidden ?? {})) params.set(key, value);
    const q = changes.q !== undefined ? changes.q : result.q;
    if (q) params.set("q", q);
    const scope = changes.scope ?? activeScope;
    if (scope === "world" && worldSlug) {
      params.set("scope", "world");
      params.set("world", worldSlug);
    }
    const type = changes.type !== undefined ? changes.type : result.type;
    if (type) params.set("type", type);
    const page = changes.page ?? 1;
    if (page > 1) params.set("page", String(page));
    const search = params.toString();
    return search ? `${action}?${search}` : action;
  };

  return (
    <div className={s.panel}>
      {worldSlug && (
        <nav className={s.scope} aria-label="Область поиска">
          <a
            href={link({ scope: "world" })}
            aria-current={activeScope === "world" ? "true" : undefined}
          >
            Этот мир{world?.name ? `: ${world.name}` : ""}
          </a>
          <a
            href={link({ scope: "all" })}
            aria-current={activeScope === "all" ? "true" : undefined}
          >
            Все доступные миры
          </a>
        </nav>
      )}

      <form className={s.form} action={action} method="get" role="search">
        {Object.entries(hidden ?? {}).map(([key, value]) => (
          <input key={key} type="hidden" name={key} value={value} />
        ))}
        <input type="hidden" name="scope" value={activeScope} />
        {activeScope === "world" && worldSlug && (
          <input type="hidden" name="world" value={worldSlug} />
        )}
        <label className={s.field}>
          <span>Запрос</span>
          <input
            className={s.input}
            type="search"
            name="q"
            defaultValue={result.q}
            maxLength={100}
            placeholder="Название, псевдоним, код или слово из текста"
          />
        </label>
        <label className={s.field}>
          <span>Тип</span>
          <select className={s.select} name="type" defaultValue={result.type}>
            <option value="">Все типы</option>
            {entityTypes.map((item) => (
              <option key={item.value} value={item.value}>
                {item.label}
              </option>
            ))}
          </select>
        </label>
        <div className={s.actions}>
          <button className={s.submit}>Найти</button>
          {(result.q || result.type) && (
            <a className={s.reset} href={link({ q: "", type: "" })}>
              Сбросить
            </a>
          )}
        </div>
      </form>

      {result.q ? (
        <>
          <p className={s.meta} role="status">
            {result.total > 0
              ? `Найдено: ${result.total}`
              : `По запросу «${result.q}» среди доступных записей ничего не найдено.`}
          </p>

          {result.groups.map((group) => (
            <section className={s.group} key={group.type} aria-label={group.label}>
              <h2 className={s.groupTitle}>
                <span aria-hidden="true">{group.glyph}</span> {group.label}
              </h2>
              <ul className={s.list}>
                {group.items.map((hit) => (
                  <li className={s.item} key={hit.id}>
                    {hit.href ? (
                      <a className={s.hit} href={hit.href}>
                        <HitBody hit={hit} query={result.q} />
                      </a>
                    ) : (
                      <div className={s.hit}>
                        <HitBody hit={hit} query={result.q} />
                      </div>
                    )}
                  </li>
                ))}
              </ul>
            </section>
          ))}

          {result.pages > 1 && (
            <nav className={s.pages} aria-label="Страницы поиска">
              {result.page > 1 && <a href={link({ page: result.page - 1 })}>← Назад</a>}
              <span>
                {result.page} / {result.pages}
              </span>
              {result.page < result.pages && (
                <a href={link({ page: result.page + 1 })}>Вперёд →</a>
              )}
            </nav>
          )}
        </>
      ) : (
        <p className={s.empty}>
          Введите название, псевдоним, код или слово из текста записи. Поиск идёт
          по доступным вам записям; закрытое в выдачу не попадает.
        </p>
      )}

      {result.create && (
        <p className={s.create}>
          <a className={s.createLink} href={result.create.href}>
            {result.create.label}
          </a>
        </p>
      )}
    </div>
  );
}
