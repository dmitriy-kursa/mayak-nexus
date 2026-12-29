/**
 * EDT-02 · v0.6.6 — форматированный основной текст записи.
 *
 * Основной текст записи хранится как состояние редактора Lexical
 * (Payload richText `body`). Модуль изоморфен: используется на сервере
 * (проверка и сохранение), в кабинете (редактор, сравнение версий) и в
 * предложениях к канону. React-зависимостей нет.
 *
 * Допустимая разметка: абзац, заголовок h1–h6, цитата, списки
 * (маркированный, нумерованный, чек-лист), жирный, курсив, подчёркивание,
 * зачёркивание, код, верхний и нижний индекс, ссылки, перенос строки,
 * разделитель, встроенные связи и вложения Payload. Всё остальное
 * превращается в обычный текст без потери содержания.
 */

export const TEXT_LIMIT = 40000;

export const FORMAT_BOLD = 1;
export const FORMAT_ITALIC = 2;
export const FORMAT_STRIKE = 4;
export const FORMAT_UNDERLINE = 8;
export const FORMAT_CODE = 16;
export const FORMAT_SUB = 32;
export const FORMAT_SUP = 64;
export const FORMAT_ALL = 127;

export type RichNode = Record<string, unknown> & { type: string };

export type RichDoc = {
  root: {
    type: "root";
    format: "";
    indent: 0;
    version: 1;
    direction: "ltr" | "rtl" | null;
    children: RichNode[];
  };
};

/** Строка текста внутри абзаца/заголовка/цитаты/пункта списка для показа и сравнения. */
export type RichRun = {
  text: string;
  format: number;
  /** Адрес ссылки или `null`. Для внутренней ссылки — «#». */
  link: string | null;
};

/** Блок текста в виде, пригодном для сравнения версий и показа без HTML. */
export type RichBlock = {
  kind: "paragraph" | "heading" | "quote" | "list";
  /** Уровень заголовка 1–6. */
  level?: number;
  /** Пункт нумерованного списка. */
  ordered?: boolean;
  /** Пункт чек-листа: отмечен или нет. `null` — не чек-лист. */
  checked?: boolean | null;
  runs: RichRun[];
};

/** Строка построчного сравнения блоков текста. */
export type BlockRow = {
  kind: "same" | "was" | "now" | "gap";
  was: RichBlock | null;
  now: RichBlock | null;
};

const MAX_NODES = 6000;
const MAX_DEPTH = 12;
const MAX_LINK = 2000;
const MAX_TEXT_NODE = 40000;

const ALIGN = new Set(["", "left", "center", "right", "justify"]);
const HEADING_TAGS = new Set(["h1", "h2", "h3", "h4", "h5", "h6"]);
const ATOM_TYPES = new Set(["relationship", "upload"]);
const KEY = /^[a-z0-9_-]{1,48}$/i;
const HEX_ID = /^[a-f0-9]{1,64}$/i;

type Ctx = { nodes: number; text: number };

const isObj = (value: unknown): value is Record<string, unknown> =>
  Boolean(value) && typeof value === "object" && !Array.isArray(value);

function parseInput(input: unknown): unknown {
  if (typeof input !== "string") return input;
  const raw = input.trim();
  if (!raw) return null;
  try {
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

const direction = (value: unknown): "ltr" | "rtl" | null =>
  value === "rtl" ? "rtl" : value === "ltr" ? "ltr" : null;

const align = (value: unknown): string =>
  typeof value === "string" && ALIGN.has(value) ? value : "";

const indentOf = (value: unknown): number => {
  const n = Number(value);
  return Number.isInteger(n) && n >= 0 ? Math.min(n, 8) : 0;
};

const positiveInt = (value: unknown, fallback: number): number => {
  const n = Number(value);
  return Number.isInteger(n) && n >= 0 && n <= 1_000_000 ? n : fallback;
};

/** Адрес ссылки: только http(s), mailto, tel, относительный путь или якорь. */
export function safeHref(value: unknown): string | null {
  const url = String(value ?? "").trim().slice(0, MAX_LINK);
  if (!url) return null;
  if (/^(https?:|mailto:|tel:)/i.test(url)) return url;
  if (url.startsWith("#")) return url;
  if (url.startsWith("/") && !url.startsWith("//")) return url;
  return null;
}

function addNode(ctx: Ctx): boolean {
  if (ctx.nodes >= MAX_NODES) return false;
  ctx.nodes += 1;
  return true;
}

function takeText(ctx: Ctx, raw: string): string {
  const text = raw.slice(0, MAX_TEXT_NODE);
  const room = TEXT_LIMIT - ctx.text;
  if (room <= 0) return "";
  const out = text.length > room ? text.slice(0, room) : text;
  ctx.text += out.length;
  return out;
}

function cleanText(node: Record<string, unknown>, ctx: Ctx): RichNode | null {
  const raw = typeof node.text === "string" ? node.text : "";
  if (!raw) return null;
  if (!addNode(ctx)) return null;
  const text = takeText(ctx, raw);
  if (!text) return null;
  const format = (Number(node.format) || 0) & FORMAT_ALL;
  return {
    type: "text",
    version: 1,
    text,
    format,
    detail: 0,
    mode: "normal",
    style: "",
  };
}

/**
 * Встроенное содержимое ссылки Payload: `fields.linkType` — custom или internal.
 * Небезопасный адрес отбрасывается — текст остаётся без ссылки.
 */
function cleanLinkFields(node: Record<string, unknown>): Record<string, unknown> | null {
  const fields = isObj(node.fields) ? node.fields : {};
  const newTab = Boolean(fields.newTab);
  if (fields.linkType === "internal") {
    const doc = isObj(fields.doc) ? fields.doc : null;
    const relationTo = typeof doc?.relationTo === "string" ? doc.relationTo : "";
    const rawValue = doc?.value;
    const id = isObj(rawValue) ? rawValue.id : rawValue;
    const validId =
      (typeof id === "number" && Number.isFinite(id) && id > 0) ||
      (typeof id === "string" && /^[a-zA-Z0-9_-]{1,64}$/.test(id));
    if (KEY.test(relationTo) && validId) {
      return {
        linkType: "internal",
        newTab,
        doc: { relationTo, value: id },
      };
    }
    // Внутренняя ссылка повреждена — пробуем сохранить как внешнюю.
  }
  const url = safeHref(fields.url);
  if (!url) return null;
  return { linkType: "custom", url, newTab };
}

function cleanInline(
  nodes: unknown[],
  ctx: Ctx,
  out: RichNode[],
  depth: number,
  linked = false,
): void {
  if (depth > MAX_DEPTH) return;
  for (const raw of nodes) {
    if (!isObj(raw)) continue;
    const type = String(raw.type ?? "");
    if (type === "text") {
      const text = cleanText(raw, ctx);
      if (text) out.push(text);
      continue;
    }
    if (type === "linebreak") {
      if (addNode(ctx)) out.push({ type: "linebreak", version: 1 });
      continue;
    }
    if (type === "tab") {
      const text = cleanText({ text: " ", format: raw.format }, ctx);
      if (text) out.push(text);
      continue;
    }
    if (type === "link" || type === "autolink") {
      if (linked) {
        // Ссылка внутри ссылки недопустима — оставляем только текст.
        cleanInline(
          Array.isArray(raw.children) ? raw.children : [],
          ctx,
          out,
          depth + 1,
          true,
        );
        continue;
      }
      const children: RichNode[] = [];
      cleanInline(
        Array.isArray(raw.children) ? raw.children : [],
        ctx,
        children,
        depth + 1,
        true,
      );
      const fields =
        type === "autolink"
          ? (() => {
              const url = safeHref(isObj(raw.fields) ? raw.fields.url : raw.url);
              return url ? { linkType: "custom", url, newTab: false } : null;
            })()
          : cleanLinkFields(raw);
      const hasText = children.some((child) => child.type !== "linebreak");
      if (!fields || !hasText) {
        out.push(...children);
        continue;
      }
      if (!addNode(ctx)) continue;
      const id = typeof raw.id === "string" && HEX_ID.test(raw.id) ? raw.id : "";
      out.push({
        type: "link",
        version: 3,
        ...(id ? { id } : {}),
        format: "",
        indent: 0,
        direction: "ltr",
        fields,
        children,
      });
      continue;
    }
    // Неизвестный встроенный узел (связь, вложение и пр.) внутри абзаца:
    // сохраняем только его текст, если он есть.
    if (Array.isArray(raw.children)) {
      cleanInline(raw.children, ctx, out, depth + 1, linked);
    } else if (typeof raw.text === "string") {
      const text = cleanText(raw, ctx);
      if (text) out.push(text);
    }
  }
}

function inlineChildren(
  node: Record<string, unknown>,
  ctx: Ctx,
  depth: number,
): RichNode[] {
  const out: RichNode[] = [];
  cleanInline(Array.isArray(node.children) ? node.children : [], ctx, out, depth);
  return out;
}

function blockNode(
  type: "paragraph" | "heading" | "quote",
  node: Record<string, unknown>,
  ctx: Ctx,
  depth: number,
  extra: Record<string, unknown> = {},
): RichNode | null {
  if (!addNode(ctx)) return null;
  return {
    type,
    version: 1,
    format: align(node.format),
    indent: indentOf(node.indent),
    direction: direction(node.direction) ?? "ltr",
    textFormat: 0,
    textStyle: "",
    ...extra,
    children: inlineChildren(node, ctx, depth + 1),
  };
}

function listItemNode(
  node: Record<string, unknown>,
  ctx: Ctx,
  depth: number,
  listType: "bullet" | "number" | "check",
  value: number,
): RichNode | null {
  if (!addNode(ctx)) return null;
  const children: RichNode[] = [];
  // В пункте списка может лежать вложенный список — его пункты поднимаем
  // в общий список с увеличенным отступом.
  const nested = Array.isArray(node.children) ? node.children : [];
  for (const child of nested) {
    if (isObj(child) && (child.type === "list" || child.type === "listitem")) continue;
    cleanInline([child], ctx, children, depth + 1);
  }
  return {
    type: "listitem",
    version: 1,
    format: "",
    indent: indentOf(node.indent),
    direction: direction(node.direction) ?? "ltr",
    value: positiveInt(node.value, value),
    checked: listType === "check" ? Boolean(node.checked) : false,
    children,
  };
}

function collectListItems(
  list: Record<string, unknown>,
  ctx: Ctx,
  depth: number,
  listType: "bullet" | "number" | "check",
  items: RichNode[],
  parentIndent = 0,
): void {
  if (depth > MAX_DEPTH) return;
  const children = Array.isArray(list.children) ? list.children : [];
  let index = 0;
  for (const child of children) {
    if (!isObj(child)) continue;
    if (child.type === "listitem") {
      index += 1;
      const item = listItemNode(child, ctx, depth, listType, index);
      if (item) {
        if (parentIndent > 0) item.indent = Math.min(indentOf(item.indent) + parentIndent, 8);
        items.push(item);
      }
      const inner = Array.isArray(child.children) ? child.children : [];
      for (const nested of inner) {
        if (isObj(nested) && nested.type === "list") {
          const nestedType =
            nested.listType === "number"
              ? "number"
              : nested.listType === "check"
                ? "check"
                : listType;
          collectListItems(nested, ctx, depth + 1, nestedType, items, parentIndent + 1);
        } else if (isObj(nested) && nested.type === "listitem") {
          collectListItems(
            { type: "list", children: [nested] },
            ctx,
            depth + 1,
            listType,
            items,
            parentIndent + 1,
          );
        }
      }
      continue;
    }
    if (child.type === "list") {
      collectListItems(child, ctx, depth + 1, listType, items, parentIndent + 1);
      continue;
    }
    // Прочий узел на уровне списка — как пункт списка из его текста.
    index += 1;
    const asItem = listItemNode({ ...child, type: "listitem" }, ctx, depth, listType, index);
    if (asItem) items.push(asItem);
  }
}

function cleanList(node: Record<string, unknown>, ctx: Ctx, depth: number): RichNode | null {
  const listType =
    node.listType === "number" ? "number" : node.listType === "check" ? "check" : "bullet";
  const items: RichNode[] = [];
  collectListItems(node, ctx, depth + 1, listType, items);
  if (!items.length) return null;
  if (!addNode(ctx)) return null;
  return {
    type: "list",
    version: 1,
    format: "",
    indent: indentOf(node.indent),
    direction: direction(node.direction) ?? "ltr",
    listType,
    start: listType === "number" ? Math.max(1, positiveInt(node.start, 1)) : 1,
    tag: listType === "number" ? "ol" : "ul",
    children: items,
  };
}

function cleanRelationship(node: Record<string, unknown>, ctx: Ctx): RichNode | null {
  const relationTo = String(node.relationTo ?? "");
  const rawValue = node.value;
  const id = isObj(rawValue) ? rawValue.id : rawValue;
  const validId =
    (typeof id === "number" && Number.isFinite(id) && id > 0) ||
    (typeof id === "string" && /^[a-zA-Z0-9_-]{1,64}$/.test(id));
  if (!KEY.test(relationTo) || !validId) return null;
  if (!addNode(ctx)) return null;
  return {
    type: "relationship",
    version: 2,
    format: "",
    relationTo,
    value: id,
  };
}

function scalar(value: unknown): string | number | boolean | null {
  if (typeof value === "string") return value.slice(0, 500);
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value === "boolean") return value;
  return null;
}

function cleanUpload(node: Record<string, unknown>, ctx: Ctx): RichNode | null {
  const relationTo = String(node.relationTo ?? "");
  const rawValue = node.value;
  const id = isObj(rawValue) ? rawValue.id : rawValue;
  const validId =
    (typeof id === "number" && Number.isFinite(id) && id > 0) ||
    (typeof id === "string" && /^[a-zA-Z0-9_-]{1,64}$/.test(id));
  if (!KEY.test(relationTo) || !validId) return null;
  if (!addNode(ctx)) return null;
  const nodeId = typeof node.id === "string" && HEX_ID.test(node.id) ? node.id : "";
  const fields: Record<string, unknown> = {};
  if (isObj(node.fields)) {
    for (const [key, value] of Object.entries(node.fields)) {
      if (!/^[a-zA-Z0-9_-]{1,40}$/.test(key)) continue;
      const v = scalar(value);
      if (v !== null) fields[key] = v;
    }
  }
  return {
    type: "upload",
    version: 3,
    ...(nodeId ? { id: nodeId } : {}),
    format: "",
    relationTo,
    value: id,
    ...(Object.keys(fields).length ? { fields } : {}),
  };
}

function textParagraph(
  text: string,
  ctx: Ctx,
): RichNode | null {
  const run = cleanText({ text }, ctx);
  if (!run) return null;
  if (!addNode(ctx)) return null;
  return {
    type: "paragraph",
    version: 1,
    format: "",
    indent: 0,
    direction: "ltr",
    textFormat: 0,
    textStyle: "",
    children: [run],
  };
}

/**
 * Таблица Lexical: строки → ячейки → блоки текста. Объединение ячеек не поддерживается:
 * каждая ячейка хранится как 1×1, содержимое чистится тем же правилами, что и
 * основной текст. Пустая ячейка получает пустой абзац — иначе Lexical не сможет её открыть.
 */
function cleanTable(raw: Record<string, unknown>, ctx: Ctx, depth: number): RichNode | null {
  if (depth > MAX_DEPTH) return null;
  const rowsRaw = Array.isArray(raw.children) ? raw.children : [];
  const rows: RichNode[] = [];
  for (const rowRaw of rowsRaw) {
    if (rows.length >= 40) break;
    if (!isObj(rowRaw) || rowRaw.type !== "tablerow") continue;
    const cellsRaw = Array.isArray(rowRaw.children) ? rowRaw.children : [];
    const cells: RichNode[] = [];
    for (const cellRaw of cellsRaw) {
      if (cells.length >= 20) break;
      if (!isObj(cellRaw) || cellRaw.type !== "tablecell") continue;
      if (!addNode(ctx)) break;
      const blocks = cleanBlocks(
        Array.isArray(cellRaw.children) ? cellRaw.children : [],
        ctx,
        depth + 2,
      );
      if (!blocks.length)
        blocks.push({
          type: "paragraph",
          version: 1,
          format: "",
          indent: 0,
          direction: "ltr",
          textFormat: 0,
          textStyle: "",
          children: [],
        });
      cells.push({
        type: "tablecell",
        version: 1,
        format: "",
        indent: 0,
        direction: direction(cellRaw.direction) ?? "ltr",
        headerState: positiveInt(cellRaw.headerState, 0) > 0 ? 1 : 0,
        colSpan: 1,
        rowSpan: 1,
        backgroundColor: null,
        children: blocks,
      });
    }
    if (!cells.length) continue;
    if (!addNode(ctx)) break;
    rows.push({
      type: "tablerow",
      version: 1,
      format: "",
      indent: 0,
      direction: direction(rowRaw.direction) ?? "ltr",
      children: cells,
    });
  }
  if (!rows.length) return null;
  if (!addNode(ctx)) return null;
  return {
    type: "table",
    version: 1,
    format: "",
    indent: 0,
    direction: direction(raw.direction) ?? "ltr",
    children: rows,
  };
}

function cleanBlocks(children: unknown[], ctx: Ctx, depth: number): RichNode[] {
  const out: RichNode[] = [];
  if (depth > MAX_DEPTH) return out;
  let inlineBuffer: unknown[] = [];
  const flushInline = () => {
    if (!inlineBuffer.length) return;
    const runs: RichNode[] = [];
    cleanInline(inlineBuffer, ctx, runs, depth + 1);
    inlineBuffer = [];
    if (!runs.length) return;
    if (!addNode(ctx)) return;
    out.push({
      type: "paragraph",
      version: 1,
      format: "",
      indent: 0,
      direction: "ltr",
      textFormat: 0,
      textStyle: "",
      children: runs,
    });
  };
  for (const raw of children) {
    if (!isObj(raw)) continue;
    const type = String(raw.type ?? "");
    if (type === "text" || type === "linebreak" || type === "link" || type === "autolink" || type === "tab") {
      inlineBuffer.push(raw);
      continue;
    }
    flushInline();
    if (type === "paragraph") {
      const block = blockNode("paragraph", raw, ctx, depth);
      if (block) out.push(block);
      continue;
    }
    if (type === "heading") {
      const tag = String(raw.tag ?? "h2");
      const heading =
        blockNode("heading", raw, ctx, depth, {
          tag: HEADING_TAGS.has(tag) ? tag : "h2",
        });
      if (heading) out.push(heading);
      continue;
    }
    if (type === "quote") {
      const block = blockNode("quote", raw, ctx, depth);
      if (block) out.push(block);
      continue;
    }
    if (type === "list") {
      const list = cleanList(raw, ctx, depth);
      if (list) out.push(list);
      continue;
    }
    if (type === "horizontalrule") {
      if (addNode(ctx)) out.push({ type: "horizontalrule", version: 1 });
      continue;
    }
    if (type === "relationship") {
      const atom = cleanRelationship(raw, ctx);
      if (atom) out.push(atom);
      continue;
    }
    if (type === "upload") {
      const atom = cleanUpload(raw, ctx);
      if (atom) out.push(atom);
      continue;
    }
    if (type === "table") {
      const table = cleanTable(raw, ctx, depth + 1);
      if (table) out.push(table);
      continue;
    }
    // Неизвестный блок: разворачиваем содержимое, не теряя текст.
    if (Array.isArray(raw.children)) {
      const inner = cleanBlocks(raw.children, ctx, depth + 1);
      if (inner.length) out.push(...inner);
      else if (typeof raw.text === "string") {
        const p = textParagraph(raw.text, ctx);
        if (p) out.push(p);
      }
    } else if (typeof raw.text === "string" && raw.text) {
      const p = textParagraph(raw.text, ctx);
      if (p) out.push(p);
    }
  }
  flushInline();
  return out;
}

export function emptyRichDoc(): RichDoc {
  return {
    root: {
      type: "root",
      format: "",
      indent: 0,
      version: 1,
      direction: "ltr",
      children: [],
    },
  };
}

/**
 * Привести произвольное состояние Lexical (из редактора кабинета, из админки
 * или из базы) к безопасному каноническому виду. Никогда не возвращает
 * ошибку: неподдерживаемые узлы разворачиваются в текст.
 */
export function sanitizeRichDoc(input: unknown): RichDoc {
  const parsed = parseInput(input);
  const root = isObj(parsed)
    ? (isObj(parsed.root) ? parsed.root : parsed)
    : null;
  const ctx: Ctx = { nodes: 0, text: 0 };
  const children = root && Array.isArray(root.children)
    ? cleanBlocks(root.children, ctx, 0)
    : [];
  return {
    root: {
      type: "root",
      format: "",
      indent: 0,
      version: 1,
      direction: (root && direction(root.direction)) ?? "ltr",
      children,
    },
  };
}

/** Каноническая JSON-строка основного текста. Пустая строка — текста нет. */
export function richJson(input: unknown): string {
  if (input === null || input === undefined || input === "") return "";
  const doc = sanitizeRichDoc(input);
  if (!doc.root.children.length) return "";
  return JSON.stringify(doc);
}

/** Разобрать JSON основного текста; повреждённый или пустой — пустой документ. */
export function parseRichDoc(json: string | null | undefined): RichDoc {
  if (!json) return emptyRichDoc();
  return sanitizeRichDoc(json);
}

/** Сколько знаков текста в разметке (с учётом меток [closed:…]). */
export function richTextLength(input: unknown): number {
  const parsed = parseInput(input);
  let count = 0;
  const walk = (node: unknown, depth: number) => {
    if (!node || typeof node !== "object" || depth > MAX_DEPTH + 2) return;
    const n = node as Record<string, unknown>;
    if (typeof n.text === "string") count += n.text.length;
    if (Array.isArray(n.children)) {
      for (const child of n.children) walk(child, depth + 1);
    }
  };
  walk(isObj(parsed) && isObj(parsed.root) ? parsed.root : parsed, 0);
  return count;
}

function inlineRuns(children: unknown[]): RichRun[] {
  const out: RichRun[] = [];
  for (const raw of children) {
    if (!isObj(raw)) continue;
    const type = String(raw.type ?? "");
    if (type === "text") {
      const text = typeof raw.text === "string" ? raw.text : "";
      if (text)
        out.push({
          text,
          format: (Number(raw.format) || 0) & FORMAT_ALL,
          link: null,
        });
    } else if (type === "linebreak") {
      out.push({ text: "\n", format: 0, link: null });
    } else if (type === "link") {
      const fields = isObj(raw.fields) ? raw.fields : {};
      const url =
        fields.linkType === "internal" ? "#" : safeHref(fields.url) ?? "#";
      for (const child of Array.isArray(raw.children) ? raw.children : []) {
        if (!isObj(child)) continue;
        if (child.type === "text") {
          const text = typeof child.text === "string" ? child.text : "";
          if (text)
            out.push({
              text,
              format: (Number(child.format) || 0) & FORMAT_ALL,
              link: url,
            });
        } else if (child.type === "linebreak") {
          out.push({ text: "\n", format: 0, link: url });
        }
      }
    } else if (Array.isArray(raw.children)) {
      out.push(...inlineRuns(raw.children));
    } else if (typeof raw.text === "string" && raw.text) {
      out.push({ text: raw.text, format: 0, link: null });
    }
  }
  return out;
}

const ATOM_LABEL: Record<string, string> = {
  relationship: "Связь",
  upload: "Вложение",
};

/** Блоки для сравнения версий и показа в предложениях. */
export function richBlocks(input: unknown): RichBlock[] {
  const doc = sanitizeRichDoc(input);
  const out: RichBlock[] = [];
  for (const node of doc.root.children) {
    const type = String(node.type ?? "");
    if (type === "paragraph") {
      out.push({ kind: "paragraph", runs: inlineRuns(Array.isArray(node.children) ? node.children : []) });
    } else if (type === "heading") {
      const tag = String(node.tag ?? "h2");
      const level = Math.min(6, Math.max(1, positiveInt(tag.slice(1), 2)));
      out.push({
        kind: "heading",
        level,
        runs: inlineRuns(Array.isArray(node.children) ? node.children : []),
      });
    } else if (type === "quote") {
      out.push({ kind: "quote", runs: inlineRuns(Array.isArray(node.children) ? node.children : []) });
    } else if (type === "list") {
      const ordered = node.listType === "number";
      const isCheck = node.listType === "check";
      for (const item of Array.isArray(node.children) ? node.children : []) {
        if (!isObj(item)) continue;
        out.push({
          kind: "list",
          ordered,
          checked: isCheck ? Boolean(item.checked) : null,
          runs: inlineRuns(Array.isArray(item.children) ? item.children : []),
        });
      }
    } else if (type === "table") {
      // Таблица в сравнении и предложениях: каждая строка — отдельный абзац,
      // ячейки через « | ».
      for (const row of Array.isArray(node.children) ? node.children : []) {
        if (!isObj(row)) continue;
        const runs: RichRun[] = [];
        const cells = Array.isArray(row.children) ? row.children : [];
        cells.forEach((cell, index) => {
          if (index > 0) runs.push({ text: " | ", format: 0, link: null });
          if (!isObj(cell)) return;
          const paragraphs = Array.isArray(cell.children) ? cell.children : [];
          paragraphs.forEach((block, blockIndex) => {
            if (!isObj(block)) return;
            const inner = inlineRuns(Array.isArray(block.children) ? block.children : []);
            if (blockIndex > 0 && inner.length) runs.push({ text: " ", format: 0, link: null });
            runs.push(...inner);
          });
        });
        out.push({ kind: "paragraph", runs });
      }
    } else if (type === "horizontalrule") {
      out.push({ kind: "paragraph", runs: [{ text: "———", format: 0, link: null }] });
    } else if (ATOM_TYPES.has(type)) {
      const relationTo = String(node.relationTo ?? "");
      const value = isObj(node.value) ? node.value.id : node.value;
      out.push({
        kind: "paragraph",
        runs: [
          {
            text: `[${ATOM_LABEL[type] ?? type}: ${relationTo}#${String(value ?? "")}]`,
            format: FORMAT_ITALIC,
            link: null,
          },
        ],
      });
    }
  }
  return out;
}

export function blocksFromJson(json: string | null | undefined): RichBlock[] {
  if (!json) return [];
  return richBlocks(json);
}

/** Подпись блока для сравнения: вид, отступы и разметка каждого фрагмента. */
export function blockKey(block: RichBlock): string {
  return JSON.stringify([
    block.kind,
    block.level ?? 0,
    block.ordered ?? false,
    block.checked ?? null,
    block.runs.map((run) => [run.text, run.format, run.link ?? ""]),
  ]);
}

const MAX_CELLS = 160_000;

/**
 * Построчное сравнение блоков двух версий основного текста.
 * Возвращает только отличия и `context` совпадающих блоков вокруг них;
 * остальное свёрнуто в строки `gap`.
 */
export function blockDiff(was: RichBlock[], now: RichBlock[], context = 2): BlockRow[] {
  const a = was;
  const b = now;
  const ka = a.map(blockKey);
  const kb = b.map(blockKey);

  let pairs: { kind: "same" | "was" | "now"; ai: number; bi: number }[] = [];
  if (a.length * b.length > MAX_CELLS) {
    const inB = new Set(kb);
    const inA = new Set(ka);
    a.forEach((_, i) => {
      if (!inB.has(ka[i])) pairs.push({ kind: "was", ai: i, bi: -1 });
    });
    b.forEach((_, j) => {
      if (!inA.has(kb[j])) pairs.push({ kind: "now", ai: -1, bi: j });
    });
    // Совпадающие блоки в fallback не показываем вовсе.
    return pairs.map((p) => ({
      kind: p.kind,
      was: p.ai >= 0 ? a[p.ai] : null,
      now: p.bi >= 0 ? b[p.bi] : null,
    }));
  }

  const n = a.length;
  const m = b.length;
  const table: number[][] = Array.from({ length: n + 1 }, () =>
    new Array<number>(m + 1).fill(0),
  );
  for (let i = n - 1; i >= 0; i -= 1) {
    for (let j = m - 1; j >= 0; j -= 1) {
      table[i][j] =
        ka[i] === kb[j]
          ? table[i + 1][j + 1] + 1
          : Math.max(table[i + 1][j], table[i][j + 1]);
    }
  }
  let i = 0;
  let j = 0;
  while (i < n && j < m) {
    if (ka[i] === kb[j]) {
      pairs.push({ kind: "same", ai: i, bi: j });
      i += 1;
      j += 1;
    } else if (table[i + 1][j] >= table[i][j + 1]) {
      pairs.push({ kind: "was", ai: i, bi: -1 });
      i += 1;
    } else {
      pairs.push({ kind: "now", ai: -1, bi: j });
      j += 1;
    }
  }
  while (i < n) pairs.push({ kind: "was", ai: i++, bi: -1 });
  while (j < m) pairs.push({ kind: "now", ai: -1, bi: j++ });

  const keep = new Set<number>();
  pairs.forEach((row, index) => {
    if (row.kind === "same") return;
    for (
      let k = Math.max(0, index - context);
      k <= Math.min(pairs.length - 1, index + context);
      k += 1
    )
      keep.add(k);
  });

  const out: BlockRow[] = [];
  let gap = false;
  pairs.forEach((row, index) => {
    if (keep.has(index)) {
      out.push({
        kind: row.kind,
        was: row.ai >= 0 ? a[row.ai] : null,
        now: row.bi >= 0 ? b[row.bi] : null,
      });
      gap = false;
    } else if (!gap) {
      out.push({ kind: "gap", was: null, now: null });
      gap = true;
    }
  });
  return out;
}

/** Плоский текст основного текста: абзацы через перевод строки. */
export function richPlain(input: unknown): string {
  const doc = sanitizeRichDoc(input);
  const lines: string[] = [];
  const collect = (node: Record<string, unknown>): string => {
    if (node.type === "text") return String(node.text ?? "");
    if (node.type === "linebreak") return "\n";
    if (node.type === "link" || node.type === "paragraph" || node.type === "heading" || node.type === "quote" || node.type === "listitem") {
      return (Array.isArray(node.children) ? node.children : [])
        .map((child) => (isObj(child) ? collect(child) : ""))
        .join("");
    }
    if (node.type === "list") {
      return (Array.isArray(node.children) ? node.children : [])
        .map((child) => (isObj(child) ? collect(child) : ""))
        .join("\n");
    }
    if (node.type === "tablecell") {
      return (Array.isArray(node.children) ? node.children : [])
        .map((child) => (isObj(child) ? collect(child) : ""))
        .join(" ");
    }
    if (node.type === "table") {
      return (Array.isArray(node.children) ? node.children : [])
        .map((row) =>
          isObj(row)
            ? (Array.isArray(row.children) ? row.children : [])
                .map((cell) => (isObj(cell) ? collect(cell) : ""))
                .join(" | ")
            : "",
        )
        .join("\n");
    }
    return "";
  };
  for (const node of doc.root.children) {
    if (node.type === "horizontalrule") continue;
    if (node.type === "relationship" || node.type === "upload") continue;
    lines.push(collect(node));
  }
  return lines.join("\n");
}
