/**
 * Текстовые правила поиска (FIND-01 · v0.6.5).
 * Чистые функции без Payload и БД: годятся и на сервере, и в браузере.
 * Подсветка строится только по разрешённому тексту, который пришёл в выдаче.
 */

export const SEARCH_MAX = 100;
export const SEARCH_TERMS_MAX = 6;
export const SEARCH_INDEX_LIMIT = 30000;
export const SEARCH_TERM_MAX = 40;

/** Запрос как его ввёл человек: пробелы схлопнуты, длина ограничена. */
export function clipQuery(raw: unknown): string {
  return String(raw ?? "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, SEARCH_MAX);
}

/** Термины в исходном написании — для SQL ILIKE (база сама не различает регистр). */
export function rawTerms(raw: string): string[] {
  return clipQuery(raw)
    .split(" ")
    .filter(Boolean)
    .slice(0, SEARCH_TERMS_MAX)
    .map((term) => term.slice(0, SEARCH_TERM_MAX));
}

/** Нормализация для сравнения: нижний регистр, ё→е, один пробел. */
export function normalize(raw: string): string {
  return String(raw ?? "")
    .toLocaleLowerCase("ru")
    .replace(/ё/g, "е")
    .replace(/\s+/g, " ")
    .trim();
}

/** Термины для сравнения в JS. */
export function termsOf(raw: string): string[] {
  return normalize(raw)
    .split(" ")
    .filter(Boolean)
    .slice(0, SEARCH_TERMS_MAX)
    .map((term) => term.slice(0, SEARCH_TERM_MAX));
}

/** Строка без пробелов, знаков и регистра — для сравнения кодов и опечаток. */
export function fold(raw: string): string {
  return normalize(raw).replace(/[^\p{L}\p{N}]+/gu, "");
}

/** Слова текста для неточного сравнения. */
export function wordsOf(raw: string): string[] {
  return normalize(raw)
    .split(/[^\p{L}\p{N}]+/u)
    .filter((word) => word.length >= 3);
}

/** Текст из разметки Lexical: только текстовые узлы. Метки закрытых фрагментов отбрасываются. */
export function lexicalText(node: unknown): string {
  const out: string[] = [];
  const walk = (value: unknown) => {
    if (!value || typeof value !== "object") return;
    if (Array.isArray(value)) {
      for (const item of value) walk(item);
      return;
    }
    const obj = value as Record<string, unknown>;
    if (typeof obj.text === "string") {
      const clean = obj.text
        .replace(/\[closed\][\s\S]*?\[\/closed\]/g, " ")
        .replace(/\[closed:[a-z0-9_-]{1,48}\]/g, " ");
      if (clean.trim()) out.push(clean);
    }
    for (const key of Object.keys(obj)) {
      if (key === "text") continue;
      walk(obj[key]);
    }
  };
  walk(node);
  return out.join(" ");
}

/**
 * Текст для поискового столбца `searchText`.
 * Только разрешённые поля: название, псевдонимы, код, метки, краткое описание и основной текст.
 * Закрытые фрагменты, заметки Мастера, Куратора и Тайна сюда не попадают.
 */
export function searchIndexText(parts: {
  name?: string | null;
  aliases?: string | null;
  code?: string | null;
  summary?: string | null;
  tags?: (string | null | undefined)[] | null;
  body?: unknown;
}): string {
  const chunks: string[] = [];
  for (const value of [parts.name, parts.aliases, parts.code, parts.summary]) {
    if (typeof value === "string" && value.trim()) chunks.push(value);
  }
  for (const tag of parts.tags ?? []) {
    if (tag && String(tag).trim()) chunks.push(String(tag));
  }
  if (parts.body) chunks.push(lexicalText(parts.body));
  return chunks
    .join(" ")
    .replace(/\s+/g, " ")
    .trim()
    .toLocaleLowerCase("ru")
    .slice(0, SEARCH_INDEX_LIMIT);
}

const escapeRegExp = (value: string) =>
  value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

export type MarkPart = { text: string; hit: boolean };

/**
 * Разбивает разрешённый текст на фрагменты для подсветки совпадений.
 * Термины сравниваются без учёта регистра и ё/е.
 */
export function markParts(text: string, query: string): MarkPart[] {
  const source = String(text ?? "");
  const terms = termsOf(query).filter((term) => term.length >= 2);
  if (!source || !terms.length) return [{ text: source, hit: false }];

  // Ищем по нормализованному тексту, но режем исходный — так подсветка
  // не съезжает из-за разной длины «ё»/«е» и регистра.
  const map: number[] = [];
  let norm = "";
  for (let i = 0; i < source.length; i += 1) {
    const ch = source[i].toLocaleLowerCase("ru").replace(/ё/g, "е");
    for (let k = 0; k < ch.length; k += 1) {
      norm += ch[k];
      map.push(i);
    }
  }

  const pattern = terms.map((term) => escapeRegExp(term)).join("|");
  const hits: { start: number; end: number }[] = [];
  for (const match of norm.matchAll(new RegExp(pattern, "g"))) {
    const start = match.index ?? 0;
    const end = start + match[0].length;
    const from = map[start] ?? 0;
    const to = (map[end - 1] ?? source.length - 1) + 1;
    const last = hits[hits.length - 1];
    if (last && from <= last.end) last.end = Math.max(last.end, to);
    else hits.push({ start: from, end: to });
  }
  if (!hits.length) return [{ text: source, hit: false }];

  const parts: MarkPart[] = [];
  let cursor = 0;
  for (const hit of hits) {
    if (hit.start > cursor) parts.push({ text: source.slice(cursor, hit.start), hit: false });
    parts.push({ text: source.slice(hit.start, hit.end), hit: true });
    cursor = hit.end;
  }
  if (cursor < source.length) parts.push({ text: source.slice(cursor), hit: false });
  return parts;
}

/** Сколько опечаток допускаем для термина такой длины. */
export function typoBudget(term: string): number {
  if (term.length >= 8) return 2;
  if (term.length >= 4) return 1;
  return 0;
}

/**
 * Расстояние Дамерау — Левенштейна (опечатка, лишняя/пропущенная буква, перестановка соседних).
 * Возвращает -1, если расстояние больше `max`.
 */
export function distance(a: string, b: string, max: number): number {
  if (a === b) return 0;
  if (Math.abs(a.length - b.length) > max) return -1;
  const rows = a.length + 1;
  const cols = b.length + 1;
  if (rows * cols > 4000) return -1;
  const d: number[][] = Array.from({ length: rows }, (_, i) =>
    Array.from({ length: cols }, (_, j) => (i === 0 ? j : j === 0 ? i : 0)),
  );
  for (let i = 1; i < rows; i += 1) {
    let rowMin = Infinity;
    for (let j = 1; j < cols; j += 1) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      let value = Math.min(
        d[i - 1][j] + 1,
        d[i][j - 1] + 1,
        d[i - 1][j - 1] + cost,
      );
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) {
        value = Math.min(value, d[i - 2][j - 2] + 1);
      }
      d[i][j] = value;
      if (value < rowMin) rowMin = value;
    }
    if (rowMin > max) return -1;
  }
  const result = d[a.length][b.length];
  return result <= max ? result : -1;
}

/**
 * Ближайшее слово к термину. Возвращает расстояние или -1.
 * Для длинных текстов `firstLetter` отсекает слова с другой первой буквой — дешевле.
 */
export function fuzzyIn(
  words: readonly string[],
  term: string,
  firstLetter = false,
): number {
  const budget = typoBudget(term);
  if (budget === 0) return -1;
  let best = -1;
  for (const word of words) {
    if (Math.abs(word.length - term.length) > budget) continue;
    if (firstLetter && word[0] !== term[0]) continue;
    const limit = best === -1 ? budget : Math.min(best - 1, budget);
    if (limit < 0) continue;
    const d = distance(term, word, limit);
    if (d >= 0 && (best === -1 || d < best)) best = d;
    if (best === 0) break;
  }
  return best;
}
