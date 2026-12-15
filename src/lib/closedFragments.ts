export const closedHelp =
  "Обратитесь к Куратору мира, Администратору или Хранителю, чтобы получить доступ к закрытой информации.";

const keyPattern = "[a-z0-9_-]{1,48}";

export function parseClosedFragments(source: string | null | undefined) {
  const fragments = new Map<string, string>();
  const pattern = new RegExp(
    `\\[closed:(${keyPattern})\\]([\\s\\S]*?)\\[/closed\\]`,
    "g",
  );
  for (const [, key, text] of (source ?? "").matchAll(pattern)) {
    if (fragments.has(key) || !text.trim() || text.includes("[closed:"))
      return null;
    fragments.set(key, text.trim());
  }
  return (source ?? "").replace(pattern, "").trim() ? null : fragments;
}

export function splitClosedMarkers(text: string) {
  return text
    .split(new RegExp(`(\\[closed:${keyPattern}\\])`, "g"))
    .map((part): { key: string } | { text: string } => {
      const match = new RegExp(`^\\[closed:(${keyPattern})\\]$`).exec(part);
      return match ? { key: match[1] } : { text: part };
    });
}
