"use client";

import { useEffect, useId, useMemo, useRef, useState } from "react";
import { usePathname } from "next/navigation";
import type { SearchHit, SearchMatched, SearchResult, SearchScope } from "@/lib/search";
import { searchAction } from "./search/actions";
import d from "./search/search.module.css";

const CTX_KEY = "mayak:search-ctx";

const matchedLabels: Record<SearchMatched, string> = {
  name: "название",
  alias: "псевдоним",
  code: "код",
  tag: "метка",
  text: "текст",
};

/** Адрес мира из пути страницы: /worlds/<slug>… */
function worldFromPath(pathname: string): string {
  const match = /^\/worlds\/([^/?#]+)/.exec(pathname ?? "");
  if (!match) return "";
  try {
    return decodeURIComponent(match[1]);
  } catch {
    return match[1];
  }
}

/**
 * FIND-01 · v0.6.5 — поиск доступен кнопкой и Ctrl/Cmd+K.
 * Сначала ищется текущий мир, явно переключается область «Все доступные».
 * Клавиши вверх/вниз, Enter, Escape. На телефоне тот же путь без горячей клавиши.
 */
export function SearchDialog() {
  const pathname = usePathname() ?? "";
  const worldSlug = worldFromPath(pathname);

  const [open, setOpen] = useState(false);
  const [q, setQ] = useState("");
  const [scope, setScope] = useState<SearchScope>("all");
  const [result, setResult] = useState<SearchResult | null>(null);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState(false);
  const [active, setActive] = useState(0);

  const dlgRef = useRef<HTMLDialogElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const baseId = useId();
  const listId = `${baseId}-list`;

  const effectiveScope: SearchScope = worldSlug && scope === "world" ? "world" : "all";

  // Ctrl/Cmd+K открывает и закрывает окно с любой страницы.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (
        (e.ctrlKey || e.metaKey) &&
        !e.altKey &&
        (e.key === "k" || e.key === "K" || e.key === "л" || e.key === "Л")
      ) {
        e.preventDefault();
        setOpen((prev) => {
          if (!prev) setScope(worldFromPath(window.location.pathname) ? "world" : "all");
          return !prev;
        });
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  // Нативный <dialog>: удерживает фокус, закрывается по Escape и возвращает фокус на кнопку.
  useEffect(() => {
    const node = dlgRef.current;
    if (!node) return;
    if (open && !node.open) {
      if (typeof node.showModal === "function") node.showModal();
      else node.setAttribute("open", "");
      window.requestAnimationFrame(() => inputRef.current?.focus());
    } else if (!open && node.open) {
      node.close();
    }
  }, [open]);

  // Возврат со страницы записи: окно открывается с тем же запросом и областью.
  useEffect(() => {
    try {
      const raw = window.sessionStorage.getItem(CTX_KEY);
      if (!raw) return;
      window.sessionStorage.removeItem(CTX_KEY);
      const ctx = JSON.parse(raw) as { q?: string; scope?: string; from?: string };
      if (!ctx || ctx.from !== pathname) return;
      if (typeof ctx.q === "string" && ctx.q) setQ(ctx.q);
      setScope(ctx.scope === "world" && worldFromPath(pathname) ? "world" : "all");
      setOpen(true);
    } catch {
      // Хранилище может быть недоступно — тогда просто не восстанавливаем окно.
    }
    // только при загрузке страницы
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Живая выдача по мере ввода. Закрытое и чужое отсекает сервер.
  useEffect(() => {
    if (!open) return;
    const query = q.trim();
    if (!query) {
      setResult(null);
      setPending(false);
      setError(false);
      return;
    }
    let cancelled = false;
    setPending(true);
    const timer = window.setTimeout(async () => {
      try {
        const res = await searchAction({
          q: query,
          scope: effectiveScope,
          world: effectiveScope === "world" && worldSlug ? worldSlug : undefined,
        });
        if (cancelled) return;
        setResult(res);
        setActive(0);
        setError(false);
      } catch {
        if (!cancelled) {
          setError(true);
          setResult(null);
        }
      } finally {
        if (!cancelled) setPending(false);
      }
    }, 220);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [open, q, effectiveScope, worldSlug]);

  const items = useMemo<SearchHit[]>(
    () => (result ? result.groups.flatMap((group) => group.items) : []),
    [result],
  );

  useEffect(() => {
    if (!open || !items.length) return;
    const node = document.getElementById(`${baseId}-opt-${active}`);
    node?.scrollIntoView({ block: "nearest" });
  }, [active, baseId, items.length, open]);

  const remember = (href?: string) => {
    try {
      window.sessionStorage.setItem(
        CTX_KEY,
        JSON.stringify({ q, scope: effectiveScope, from: pathname, href }),
      );
    } catch {
      // без хранилища просто нечего восстанавливать
    }
  };

  const go = (href: string) => {
    remember(href);
    setOpen(false);
    window.location.assign(href);
  };

  const allHref = () => {
    const params = new URLSearchParams();
    if (q.trim()) params.set("q", q.trim());
    if (effectiveScope === "world" && worldSlug) {
      params.set("scope", "world");
      params.set("world", worldSlug);
    }
    const search = params.toString();
    return search ? `/search?${search}` : "/search";
  };

  const query = q.trim();
  const status = !query
    ? "Введите название, псевдоним, код или слово из текста записи."
    : error
      ? "Поиск временно недоступен. Попробуйте ещё раз."
      : pending && !result
        ? "Ищем…"
        : result && result.total === 0
          ? "Среди доступных записей ничего не найдено."
          : result
            ? `Найдено: ${result.total}`
            : pending
              ? "Ищем…"
              : "";

  const onInputKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "Escape") {
      e.preventDefault();
      setOpen(false);
      return;
    }
    if (e.key === "ArrowDown") {
      e.preventDefault();
      if (items.length) setActive((prev) => (prev + 1) % items.length);
      return;
    }
    if (e.key === "ArrowUp") {
      e.preventDefault();
      if (items.length) setActive((prev) => (prev - 1 + items.length) % items.length);
      return;
    }
    if (e.key === "Enter") {
      const hit = items[active];
      if (hit && hit.href && !pending) {
        e.preventDefault();
        go(hit.href);
      }
    }
  };

  return (
    <>
      <a
        href="/search"
        className={d.trigger}
        aria-expanded={open}
        aria-haspopup="dialog"
        onClick={(e) => {
          if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return;
          e.preventDefault();
          setScope(worldSlug ? "world" : "all");
          setOpen(true);
        }}
      >
        Поиск
        <kbd>Ctrl K</kbd>
      </a>

      <dialog
        ref={dlgRef}
        className={d.dialog}
        aria-label="Поиск по архиву"
        onCancel={(e) => {
          e.preventDefault();
          setOpen(false);
        }}
        onClose={() => setOpen(false)}
        onClick={(e) => {
          if (e.target === dlgRef.current) setOpen(false);
        }}
      >
        <form action="/search" method="get" role="search" onSubmit={() => remember()}>
          <div className={d.dialogHead}>
            <input
              ref={inputRef}
              className={d.dialogInput}
              type="search"
              name="q"
              value={q}
              onChange={(e) => setQ(e.target.value)}
              onKeyDown={onInputKeyDown}
              placeholder="Название, псевдоним, код или слово из текста"
              maxLength={100}
              autoComplete="off"
              role="combobox"
              aria-expanded={items.length > 0}
              aria-controls={listId}
              aria-autocomplete="list"
              aria-label="Поиск по архиву"
              aria-activedescendant={items[active] ? `${baseId}-opt-${active}` : undefined}
            />
            <button
              type="button"
              className={d.dialogClose}
              aria-label="Закрыть поиск"
              onClick={() => setOpen(false)}
            >
              ✕
            </button>
          </div>

          <div className={d.dialogScope} role="group" aria-label="Область поиска">
            {worldSlug && (
              <button
                type="button"
                aria-pressed={effectiveScope === "world"}
                onClick={() => setScope("world")}
              >
                Этот мир
              </button>
            )}
            <button
              type="button"
              aria-pressed={effectiveScope === "all"}
              onClick={() => setScope("all")}
            >
              Все доступные миры
            </button>
          </div>

          <input type="hidden" name="scope" value={effectiveScope} />
          {effectiveScope === "world" && worldSlug && (
            <input type="hidden" name="world" value={worldSlug} />
          )}
        </form>

        <div className={d.dialogBody}>
          <p className={d.dialogStatus} role="status" data-error={error || undefined}>
            {status}
          </p>

          {result && result.groups.length > 0 && (
            <div id={listId} role="listbox" aria-label="Результаты поиска">
              {result.groups.map((group) => (
                <div
                  key={group.type}
                  className={d.dialogGroup}
                  role="group"
                  aria-label={group.label}
                >
                  <h3 className={d.dialogGroupTitle}>
                    <span aria-hidden="true">{group.glyph}</span> {group.label}
                  </h3>
                  <ul className={d.dialogList}>
                    {group.items.map((hit) => {
                      const index = items.indexOf(hit);
                      const where = [
                        hit.worldName
                          ? hit.guest
                            ? `из мира ${hit.worldName}`
                            : hit.worldName
                          : "",
                        `совпадение: ${matchedLabels[hit.matched]}`,
                      ]
                        .filter(Boolean)
                        .join(" · ");
                      const label = (
                        <>
                          <span className={d.dialogHitName}>
                            {hit.name}
                            {hit.code ? ` · ${hit.code}` : ""}
                          </span>
                          <span className={d.dialogHitWhere}>{where}</span>
                        </>
                      );
                      return (
                        <li key={hit.id}>
                          {hit.href ? (
                            <a
                              id={`${baseId}-opt-${index}`}
                              role="option"
                              aria-selected={index === active}
                              className={d.dialogHit}
                              href={hit.href}
                              onMouseEnter={() => setActive(index)}
                              onClick={(e) => {
                                if (
                                  e.metaKey ||
                                  e.ctrlKey ||
                                  e.shiftKey ||
                                  e.altKey ||
                                  e.button !== 0 ||
                                  !hit.href
                                )
                                  return;
                                e.preventDefault();
                                go(hit.href);
                              }}
                            >
                              {label}
                            </a>
                          ) : (
                            <span className={d.dialogHit}>{label}</span>
                          )}
                        </li>
                      );
                    })}
                  </ul>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className={d.dialogFoot}>
          <a href={allHref()}>Все результаты</a>
          {result?.create && <a href={result.create.href}>{result.create.label}</a>}
        </div>
      </dialog>
    </>
  );
}
