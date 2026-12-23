/**
 * TABLE-01 (v0.6.7) — «Стол мастера»: личные заметки и перенос в «Итоги игры».
 *
 * Заметка стола живёт только в браузере мастера (localStorage, ключ по
 * пользователю и миру) и на сервер ничего не отправляет: ни записи, ни заявки
 * она не создаёт (D-01 — локальная заметка не маршрут канонизации).
 *
 * «Перенести в итоги» кладёт снимок заметки в sessionStorage этой же вкладки и
 * открывает «Итоги игры». Форма подставляет текст в «Что произошло?» и
 * добавляет быстрых NPC отдельными последствиями типа «Персонаж» — вводить
 * заново не нужно. Сервер в переносе не участвует: заявка появляется только
 * по явному «Сохранить черновик» / «Отправить Куратору» в самой форме.
 */

/** Ключ снимка переноса в sessionStorage. */
export const TABLE_HANDOFF_KEY = "mayak:table-handoff";

/** Не больше последствий, чем в одном пакете «Итогов игры» (QUICK_ITEMS_LIMIT). */
export const TABLE_NPC_LIMIT = 20;

/** Длина названия события — как у «Названия события» в «Итогах игры». */
export const TABLE_TITLE_LIMIT = 160;

/** Длина заметки — как у текста последствия в «Итогах игры». */
export const TABLE_NOTE_LIMIT = 40000;

/** Сколько недавних карточек помнить в браузере. */
export const TABLE_RECENT_LIMIT = 8;

/** Быстрый NPC: имя и необязательная деталь. */
export type TableNpc = { name: string; detail: string };

/** Состояние стола в браузере мастера: заметка, быстрые NPC, закрепления и недавнее. */
export type TableDeskState = {
  /** Название события: подставляется в «Название события» в «Итогах игры». */
  title: string;
  note: string;
  npcs: TableNpc[];
  pins: number[];
  recent: number[];
};

/** Снимок заметки для «Итогов игры» (sessionStorage, одна вкладка). */
export type TableHandoff = {
  world: number;
  user: number;
  title: string;
  note: string;
  npcs: TableNpc[];
};

const positiveInt = (value: unknown): number => {
  const n = Number(value);
  return Number.isSafeInteger(n) && n > 0 ? n : 0;
};

export const emptyDeskState = (): TableDeskState => ({
  title: "",
  note: "",
  npcs: [],
  pins: [],
  recent: [],
});

/** Ключ состояния стола: у каждого мастера и мира свой. */
export const deskStorageKey = (userId: number, worldId: number) =>
  `mayak:table:${userId}:${worldId}`;

const cleanNpc = (value: unknown): TableNpc | null => {
  if (!value || typeof value !== "object") return null;
  const raw = value as Record<string, unknown>;
  const name = String(raw.name ?? "").trim().slice(0, 160);
  if (!name) return null;
  const detail = typeof raw.detail === "string" ? raw.detail.trim().slice(0, 1200) : "";
  return { name, detail };
};

const cleanNpcs = (value: unknown): TableNpc[] =>
  (Array.isArray(value) ? value : [])
    .map(cleanNpc)
    .filter((npc): npc is TableNpc => npc !== null)
    .slice(0, TABLE_NPC_LIMIT);

const cleanIds = (value: unknown, limit: number): number[] => {
  const out: number[] = [];
  for (const item of Array.isArray(value) ? value : []) {
    const id = positiveInt(item);
    if (id && !out.includes(id)) out.push(id);
    if (out.length >= limit) break;
  }
  return out;
};

/** Разобрать сохранённое состояние стола; битые данные — пустой стол. */
export function parseDeskState(raw: string | null): TableDeskState {
  if (!raw) return emptyDeskState();
  let data: unknown;
  try {
    data = JSON.parse(raw);
  } catch {
    return emptyDeskState();
  }
  if (!data || typeof data !== "object") return emptyDeskState();
  const value = data as Record<string, unknown>;
  return {
    title:
      typeof value.title === "string"
        ? value.title.slice(0, TABLE_TITLE_LIMIT)
        : "",
    note:
      typeof value.note === "string"
        ? value.note.slice(0, TABLE_NOTE_LIMIT)
        : "",
    npcs: cleanNpcs(value.npcs),
    pins: cleanIds(value.pins, 200),
    recent: cleanIds(value.recent, TABLE_RECENT_LIMIT),
  };
}

/** Разобрать снимок переноса; без мира или без содержимого — null. */
export function parseTableHandoff(raw: string | null): TableHandoff | null {
  if (!raw) return null;
  let data: unknown;
  try {
    data = JSON.parse(raw);
  } catch {
    return null;
  }
  if (!data || typeof data !== "object") return null;
  const value = data as Record<string, unknown>;
  const world = positiveInt(value.world);
  if (!world) return null;
  const title =
    typeof value.title === "string"
      ? value.title.slice(0, TABLE_TITLE_LIMIT)
      : "";
  const note =
    typeof value.note === "string"
      ? value.note.slice(0, TABLE_NOTE_LIMIT)
      : "";
  const npcs = cleanNpcs(value.npcs);
  if (!title.trim() && !note.trim() && !npcs.length) return null;
  return { world, user: positiveInt(value.user), title, note, npcs };
}

export function makeTableHandoff(input: {
  world: number;
  user: number;
  title: string;
  note: string;
  npcs: TableNpc[];
}): TableHandoff {
  return {
    world: positiveInt(input.world),
    user: positiveInt(input.user),
    title: String(input.title ?? "").slice(0, TABLE_TITLE_LIMIT),
    note: String(input.note ?? "").slice(0, TABLE_NOTE_LIMIT),
    npcs: cleanNpcs(input.npcs),
  };
}

/**
 * Название события для «Итогов игры» (v0.6.8): поле «Название события» стола,
 * а если оно пустое — первая непустая строка заметки. Так перенос не оставляет
 * «Название события» пустым и не требует ввода заново.
 */
export function handoffEventTitle(handoff: TableHandoff): string {
  const field = handoff.title.trim();
  if (field) return field.slice(0, TABLE_TITLE_LIMIT);
  for (const line of handoff.note.split(/\r?\n/)) {
    const text = line.replace(/\s+/g, " ").trim();
    if (text) return text.slice(0, TABLE_TITLE_LIMIT);
  }
  return "";
}

/** Последствие «Итогов игры», каким его видит форма после переноса. */
export type TableHandoffItem = {
  type: "character";
  name: string;
  summary: string;
  text: string;
};

/** Пометка для быстрого NPC без детали — чтобы перенос не требовал ввода. */
export const TABLE_NPC_FALLBACK = "Отмечен мастером за столом игры.";

/** Пометка для «Что произошло?», если заметка пуста, а быстрые NPC есть. */
export const TABLE_NOTE_FALLBACK =
  "Итоги игры: отмечены новые персонажи со стола мастера.";

/** Быстрые NPC → новые последствия типа «Персонаж» (не больше limit штук). */
export function tableHandoffItems(
  handoff: TableHandoff,
  limit: number,
): TableHandoffItem[] {
  const room = Math.max(0, Math.min(limit, TABLE_NPC_LIMIT));
  return handoff.npcs.slice(0, room).map((npc) => ({
    type: "character" as const,
    name: npc.name,
    // Деталь у быстрого NPC необязательна, а «Итоги игры» без описания последствие не
    // принимают: подставляем нейтральную пометку, а не выдумываем факт мира.
    summary: npc.detail || TABLE_NPC_FALLBACK,
    text: "",
  }));
}

/** После сохранения или отправки «Итогов» перенесённая заметка стола очищается. */
export function deskStateAfterTransfer(state: TableDeskState): TableDeskState {
  return { ...state, title: "", note: "", npcs: [] };
}

const browser = () => (typeof window === "undefined" ? null : window);

/** Прочитать состояние стола из браузера; без хранилища — пустой стол. */
export function loadDeskState(userId: number, worldId: number): TableDeskState {
  const win = browser();
  if (!win) return emptyDeskState();
  try {
    return parseDeskState(win.localStorage.getItem(deskStorageKey(userId, worldId)));
  } catch {
    return emptyDeskState();
  }
}

/** Записать состояние стола в браузер. false — хранилище недоступно. */
export function saveDeskState(
  userId: number,
  worldId: number,
  state: TableDeskState,
): boolean {
  const win = browser();
  if (!win) return false;
  try {
    win.localStorage.setItem(
      deskStorageKey(userId, worldId),
      JSON.stringify(state),
    );
    return true;
  } catch {
    return false;
  }
}

/**
 * «Итоги игры» сохранены или отправлены — убираем перенесённые текст и NPC
 * из заметки стола, чтобы повторный перенос не завёл дубли.
 * Закрепления и недавнее остаются.
 */
export function clearDeskNote(userId: number, worldId: number): void {
  const win = browser();
  if (!win || !positiveInt(userId) || !positiveInt(worldId)) return;
  try {
    const key = deskStorageKey(userId, worldId);
    const raw = win.localStorage.getItem(key);
    if (raw === null) return;
    const state = parseDeskState(raw);
    if (!state.title && !state.note && !state.npcs.length) return;
    win.localStorage.setItem(
      key,
      JSON.stringify(deskStateAfterTransfer(state)),
    );
  } catch {
    // хранилища нет — чистить нечего
  }
}
