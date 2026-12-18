import type { Entity } from "@/payload-types";

/**
 * Летопись мира — последовательность канонических событий по календарю самого мира.
 *
 * Миры живут по разным календарям, поэтому единой даты для сортировки нет:
 * внутримировая дата хранится текстом — так, как её называет Куратор
 * («61 год после прибытия «Зенита»»), — а порядок задаёт число `inWorldOrder`
 * (обычно год по календарю мира). Дата игры за столом — запасной ключ: она решает,
 * что раньше, если внутримировые даты совпали или не проставлены.
 *
 * В летопись попадают не сессии, а значимые последствия игр: событие отмечает
 * Куратор мира (`inChronicle`).
 */
export const chronicleHint =
  "В летопись попадают канонические события мира — значимые последствия игр, а не каждая сессия. Порядок задаёт внутримировая дата, дата игры — запасной ключ.";

export const chronicleEmpty =
  "В летописи этого мира пока нет доступных вам событий.";

/** Поля события, которых достаточно для летописи и её редактора у Куратора. */
export const chronicleSelect = {
  name: true,
  slug: true,
  summary: true,
  era: true,
  inWorldDate: true,
  inWorldOrder: true,
  inChronicle: true,
  gameDate: true,
  visibility: true,
  code: true,
} as const;

type Ordered = Pick<Entity, "id" | "inWorldOrder" | "gameDate">;

const orderOf = (row: Ordered): number | null =>
  typeof row.inWorldOrder === "number" && Number.isFinite(row.inWorldOrder)
    ? row.inWorldOrder
    : null;

const timeOf = (row: Ordered): number | null => {
  const time = row.gameDate ? Date.parse(row.gameDate) : NaN;
  return Number.isFinite(time) ? time : null;
};

/**
 * Порядок летописи: сначала события с числовым порядком (по возрастанию),
 * затем — по дате игры, затем — по номеру записи. События без порядка
 * оказываются в конце, а не в начале.
 */
export function orderChronicle<T extends Ordered>(rows: readonly T[]): T[] {
  return [...rows].sort((a, b) => {
    const ao = orderOf(a);
    const bo = orderOf(b);
    if (ao !== null || bo !== null) {
      if (ao === null) return 1;
      if (bo === null) return -1;
      if (ao !== bo) return ao - bo;
    }
    const at = timeOf(a);
    const bt = timeOf(b);
    if (at !== null || bt !== null) {
      if (at === null) return 1;
      if (bt === null) return -1;
      if (at !== bt) return at - bt;
    }
    return a.id - b.id;
  });
}

/** Дата игры за столом в виде ДД.ММ.ГГГГ (полночь picker-а хранится в UTC). */
export function formatGameDate(value: string | null | undefined): string | null {
  if (!value) return null;
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return null;
  const day = String(date.getUTCDate()).padStart(2, "0");
  const month = String(date.getUTCMonth() + 1).padStart(2, "0");
  return `${day}.${month}.${date.getUTCFullYear()}`;
}
