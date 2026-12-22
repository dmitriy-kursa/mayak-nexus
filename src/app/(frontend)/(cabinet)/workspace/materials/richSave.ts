import { parseRichDoc, richJson, richPlain, richTextLength, TEXT_LIMIT } from "@/lib/richDoc";
import { prepareClosedBody } from "@/lib/closedBody";

/**
 * EDT-02 · v0.6.6 — разбор основного текста из формы редактора.
 *
 * Клиент присылает состояние Lexical строкой JSON. До канонизации проверяем его
 * форму: документ должен иметь корень `root` со списком блоков. Строка чужого
 * формата — ошибка формы («обновите страницу и повторите правку»), а не тихая
 * замена текста пустотой.
 *
 * Модуль серверный: `prepareClosedBody` работает с `node:crypto` и вызывается
 * только из `save.ts`.
 */

export {
  parseRichDoc,
  prepareClosedBody,
  richJson,
  richPlain,
  richTextLength,
  TEXT_LIMIT,
};

/** Состояние редактора Lexical: `{ root: { type: "root", children: [...] } }`. */
export function isRichState(raw: unknown): boolean {
  if (typeof raw !== "string") return false;
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return false;
  }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return false;
  const root = (parsed as { root?: unknown }).root;
  if (!root || typeof root !== "object" || Array.isArray(root)) return false;
  const block = root as { type?: unknown; children?: unknown };
  return block.type === "root" && Array.isArray(block.children);
}
