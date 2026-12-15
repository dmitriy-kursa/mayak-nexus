import { randomUUID } from "node:crypto";
import { APIError, type CollectionBeforeValidateHook } from "payload";
import { parseClosedFragments } from "./closedFragments";
import type { World } from "@/payload-types";

// Only ordinary, contiguous Lexical text is eligible. Never serialize hidden
// text into the public rich-text value, including on draft saves.
export const storeClosed: CollectionBeforeValidateHook<World> = ({
  data,
  originalDoc,
}) => {
  if (!data) return data;
  const existing =
    data.closedFragments === undefined
      ? originalDoc?.closedFragments
      : data.closedFragments;
  const fragments = parseClosedFragments(existing);
  const fail = (): never => {
    throw new APIError(
      "Проверьте [closed]…[/closed]: используйте обычный текст без ссылок, вложенности и смены форматирования, в одном абзаце. Проверьте также ключи закрытых фрагментов.",
      400,
    );
  };
  if (!fragments) return fail();
  if (!data.description?.root) return data;
  const description = structuredClone(data.description);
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
          /\[\/?closed/i.test(secret)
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
    if (/\[\/?closed/i.test(rest)) fail();
    n.text = text;
  }
  walk(description.root);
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
    /\[\/?closed/i.test(
      allText(description.root).replace(/\[closed:[a-z0-9_-]{1,48}\]/g, ""),
    )
  )
    fail();
  if ([...fragments.keys()].some((key) => !used.has(key)))
    throw new APIError(
      "Удалите неиспользуемый фрагмент из поля «Закрытые фрагменты» или верните его метку в описание.",
      400,
    );
  data.description = description;
  data.closedFragments =
    [...fragments]
      .map(([key, text]) => `[closed:${key}]${text}[/closed]`)
      .join("\n") || null;
  return data;
};
