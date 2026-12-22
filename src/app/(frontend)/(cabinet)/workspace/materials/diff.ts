/**
 * EDIT-01 · v0.6.5 — построчное сравнение для панели конфликта.
 * Чистые функции: годятся и на сервере, и в браузере.
 */

export type DiffKind = "same" | "mine" | "theirs";
export type DiffRow = { kind: DiffKind; text: string };
export type DiffView = DiffRow | { kind: "gap"; text: string };

const MAX_CELLS = 250_000;

/**
 * Построчное сравнение двух версий основного текста.
 * `mine` — строки только у пользователя, `theirs` — строки только в новой версии.
 */
export function lineDiff(mine: string, theirs: string): DiffRow[] {
  const a = String(mine ?? "").split(/\r?\n/);
  const b = String(theirs ?? "").split(/\r?\n/);

  // Слишком большой текст — без таблицы, показываем только различающиеся строки.
  if (a.length * b.length > MAX_CELLS) {
    const inB = new Set(b);
    const inA = new Set(a);
    return [
      ...a.filter((line) => !inB.has(line)).map((text) => ({ kind: "mine" as const, text })),
      ...b.filter((line) => !inA.has(line)).map((text) => ({ kind: "theirs" as const, text })),
    ];
  }

  const n = a.length;
  const m = b.length;
  const table: number[][] = Array.from({ length: n + 1 }, () =>
    new Array<number>(m + 1).fill(0),
  );
  for (let i = n - 1; i >= 0; i -= 1) {
    for (let j = m - 1; j >= 0; j -= 1) {
      table[i][j] =
        a[i] === b[j]
          ? table[i + 1][j + 1] + 1
          : Math.max(table[i + 1][j], table[i][j + 1]);
    }
  }

  const rows: DiffRow[] = [];
  let i = 0;
  let j = 0;
  while (i < n && j < m) {
    if (a[i] === b[j]) {
      rows.push({ kind: "same", text: a[i] });
      i += 1;
      j += 1;
    } else if (table[i + 1][j] >= table[i][j + 1]) {
      rows.push({ kind: "mine", text: a[i] });
      i += 1;
    } else {
      rows.push({ kind: "theirs", text: b[j] });
      j += 1;
    }
  }
  while (i < n) {
    rows.push({ kind: "mine", text: a[i] });
    i += 1;
  }
  while (j < m) {
    rows.push({ kind: "theirs", text: b[j] });
    j += 1;
  }
  return rows;
}

/** Оставить только отличия и по `context` строк контекста вокруг каждого из них. */
export function changesOnly(rows: DiffRow[], context = 2): DiffView[] {
  const keep = new Set<number>();
  rows.forEach((row, index) => {
    if (row.kind === "same") return;
    for (
      let i = Math.max(0, index - context);
      i <= Math.min(rows.length - 1, index + context);
      i += 1
    )
      keep.add(i);
  });
  const out: DiffView[] = [];
  let gap = false;
  rows.forEach((row, index) => {
    if (keep.has(index)) {
      out.push(row);
      gap = false;
    } else if (!gap) {
      out.push({ kind: "gap", text: "…" });
      gap = true;
    }
  });
  return out;
}

/** Есть ли между версиями отличия в тексте. */
export function textDiffers(mine: string, theirs: string): boolean {
  return String(mine ?? "") !== String(theirs ?? "");
}
