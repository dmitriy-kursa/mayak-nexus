import { randomUUID } from "node:crypto";
import { APIError, type CollectionBeforeValidateHook } from "payload";
import { parseClosedFragments } from "./closedFragments";

// Тот же разбор [closed]…[/closed], что и у описания мира, но для основного
// текста записи: скрытая часть уезжает в поле closedFragments записи.
// В публичном значении rich-text скрытый текст не остаётся никогда, в том числе
// при сохранении черновика.
export const storeEntityClosed: CollectionBeforeValidateHook = ({
  data,
  originalDoc,
}) => {
  if (!data) return data;
  const doc = data as Record<string, unknown>;
  const old = originalDoc as Record<string, unknown> | undefined;
  const existing =
    doc.closedFragments === undefined
      ? old?.closedFragments
      : doc.closedFragments;
  const fragments = parseClosedFragments(
    typeof existing === "string" ? existing : null,
  );
  const fail = (): never => {
    throw new APIError(
      "Проверьте [closed]…[/closed]: используйте обычный текст без ссылок, вложенности и смены форматирования, в одном абзаце. Проверьте также ключи закрытых фрагментов.",
      400,
    );
  };
  if (!fragments) return fail();
  const rich = doc.body as Record<string, any> | null | undefined;
  if (!rich?.root) return data;
  const body = structuredClone(rich);
  const used = new Set<string>();
  function walk(node: unknown, linked = false): void {
    if (!node || typeof node !== "object") return;
    const n = node as Record<string, unknown>;
    if (Array.isArray(n.children)) {
      for (const child of n.children)
        walk(child, linked || n.type === "link" || n.type === "autolink");
    }
    if (typeof n.text !== "string") return;
    const text = n.text.replace(
      /\[closed\]([\s\S]*?)\[\/closed\]/g,
      (_, secret: string) => {
        if (
          linked ||
          n.type !== "text" ||
          !secret.trim() ||
          /\[closed/i.test(secret)
        )
          return fail();
        const key = randomUUID();
        fragments!.set(key, secret.trim());
        return `[closed:${key}]`;
      },
    );
    const rest = text.replace(
      /\[closed:([a-z0-9_-]{1,48})\]/g,
      (_, key: string) => {
        if (linked || !fragments!.has(key)) return fail();
        used.add(key);
        return "";
      },
    );
    if (/\[closed/i.test(rest)) fail();
    n.text = text;
  }
  walk(body.root);
  function allText(node: unknown): string {
    if (!node || typeof node !== "object") return "";
    const n = node as Record<string, unknown>;
    return typeof n.text === "string"
      ? n.text
      : Array.isArray(n.children)
        ? n.children.map(allText).join("")
        : "";
  }
  if (
    /\[closed/i.test(
      allText(body.root).replace(/\[closed:[a-z0-9_-]{1,48}\]/g, ""),
    )
  )
    fail();
  if ([...fragments.keys()].some((key) => !used.has(key)))
    throw new APIError(
      "Удалите неиспользуемый фрагмент из поля «Закрытые фрагменты» или верните его метку в основной текст.",
      400,
    );
  doc.body = body;
  doc.closedFragments =
    [...fragments]
      .map(([key, text]) => `[closed:${key}]${text}[/closed]`)
      .join("\n") || null;
  return data;
};
