import { randomUUID } from "node:crypto";
import { parseClosedFragments } from "./closedFragments";
import type { RichDoc } from "./richDoc";

/**
 * EDT-02 · v0.6.6 — [closed] в основном тексте при сохранении из кабинета.
 *
 * Крючок коллекции (`storeEntityClosed`) превращает `[closed]текст[/closed]`
 * в метку `[closed:ключ]` и хранит содержимое в поле `closedFragments`.
 * В кабинете мастер редактирует текст с метками и может вставить новую пару
 * в любой абзац с разметкой. Чтобы автосохранение не падало на повторной
 * отправке того же текста, здесь:
 *  - новая пара получает ключ уже существующего фрагмента с тем же текстом;
 *  - новая пара с новым текстом получает новый ключ;
 *  - фрагменты, чьи метки исчезли из текста, удаляются.
 * Ссылки, вложенность и разрыв пары разметкой не трогаем — их отклонит
 * крючок с понятным сообщением.
 */
export function prepareClosedBody(
  body: RichDoc,
  previous: string | null | undefined,
): { body: RichDoc; closedFragments: string | null } {
  const fragments = new Map(parseClosedFragments(previous) ?? []);
  const byText = new Map<string, string>();
  for (const [key, text] of fragments) if (!byText.has(text)) byText.set(text, key);
  const used = new Set<string>();
  const doc = structuredClone(body);

  const walk = (node: unknown, linked: boolean): void => {
    if (!node || typeof node !== "object") return;
    const n = node as Record<string, unknown>;
    const inLink = linked || n.type === "link" || n.type === "autolink";
    if (Array.isArray(n.children)) {
      for (const child of n.children) walk(child, inLink);
    }
    if (typeof n.text !== "string") return;
    let text = n.text.replace(
      /\[closed\]([\s\S]*?)\[\/closed\]/g,
      (match: string, raw: string) => {
        const secret = String(raw).trim();
        if (inLink || !secret || /\[closed/i.test(secret)) return match;
        let key = byText.get(secret);
        if (!key) {
          key = randomUUID();
          fragments.set(key, secret);
          byText.set(secret, key);
        }
        used.add(key);
        return `[closed:${key}]`;
      },
    );
    text = text.replace(
      /\[closed:([a-z0-9_-]{1,48})\]/g,
      (match: string, key: string) => {
        if (inLink || !fragments.has(key)) return match;
        used.add(key);
        return match;
      },
    );
    n.text = text;
  };
  walk(doc.root, false);

  const kept = [...fragments].filter(([key]) => used.has(key));
  return {
    body: doc,
    closedFragments: kept.length
      ? kept.map(([key, text]) => `[closed:${key}]${text}[/closed]`).join("\n")
      : null,
  };
}
