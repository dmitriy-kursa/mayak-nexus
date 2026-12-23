"use client";

import { useEffect, useMemo, useState } from "react";
import type { ReactNode } from "react";
import { CABINET } from "@/lib/cabinet";
import { entityType } from "@/lib/entities";
import {
  TABLE_HANDOFF_KEY,
  TABLE_NPC_LIMIT,
  TABLE_RECENT_LIMIT,
  TABLE_TITLE_LIMIT,
  emptyDeskState,
  loadDeskState,
  makeTableHandoff,
  saveDeskState,
  type TableDeskState,
} from "@/lib/tableHandoff";
import s from "./table.module.css";

export type TableRecord = { id: number; name: string; type: string };

type Panel = "records" | "card" | "notes";

const PANELS: { key: Panel; label: string }[] = [
  { key: "records", label: "Записи" },
  { key: "card", label: "Карточка" },
  { key: "notes", label: "Заметки" },
];

/**
 * TABLE-01 (v0.6.7) — рабочий стол мастера за партией.
 *
 * Слева — закреплённое, недавнее и все записи мира; в центре — карточка
 * записи (её рисует сервер, права проверены там же); справа — личные
 * заметки и быстрые NPC. Всё, что вводится справа, живёт только в этом
 * браузере (localStorage) и на сервер не уходит: ни записи, ни заявки
 * заметка не создаёт. «Перенести в итоги» кладёт снимок заметки в
 * sessionStorage и открывает «Итоги игры» с уже заполненным текстом.
 * На телефоне три панели переключаются, ввод при этом не теряется.
 */
export function TableDesk({
  userId,
  world,
  records,
  recordsFailed,
  cardId,
  card,
  quickHref,
}: {
  userId: number;
  world: { id: number; name: string };
  records: TableRecord[];
  /** Не удалось загрузить список записей — это не то же самое, что пустой мир. */
  recordsFailed?: boolean;
  cardId: number | null;
  /** Готовая карточка (серверный рендер) или null, если запись не открылась. */
  card: ReactNode;
  /** Адрес «Итогов игры» для этого мира. */
  quickHref: string;
}) {
  const [state, setState] = useState<TableDeskState>(emptyDeskState);
  const [panel, setPanel] = useState<Panel>(cardId ? "card" : "records");
  const [filter, setFilter] = useState("");
  const [npcName, setNpcName] = useState("");
  const [npcDetail, setNpcDetail] = useState("");
  const [notice, setNotice] = useState("");
  const [stored, setStored] = useState(true);
  const [closed, setClosed] = useState(false);

  // Загружаем заметку из браузера после монтирования (на сервере localStorage нет)
  // и запоминаем открытую карточку в «Недавнее».
  useEffect(() => {
    const loaded = loadDeskState(userId, world.id);
    let next = loaded;
    if (cardId && !loaded.recent.includes(cardId)) {
      next = {
        ...loaded,
        recent: [cardId, ...loaded.recent].slice(0, TABLE_RECENT_LIMIT),
      };
      saveDeskState(userId, world.id, next);
    }
    setState(next);
  }, [userId, world.id, cardId]);

  const byId = useMemo(
    () => new Map(records.map((record) => [record.id, record])),
    [records],
  );
  const pins = state.pins
    .map((id) => byId.get(id))
    .filter((record): record is TableRecord => Boolean(record));
  const recent = state.recent
    .map((id) => byId.get(id))
    .filter((record): record is TableRecord => Boolean(record))
    .filter((record) => !state.pins.includes(record.id));
  const shown = filter.trim()
    ? records.filter((record) =>
        record.name.toLowerCase().includes(filter.trim().toLowerCase()),
      )
    : records;
  const pinned = Boolean(cardId && state.pins.includes(cardId));

  const href = (id: number) => `${CABINET.table}?world=${world.id}&card=${id}`;

  function update(patch: Partial<TableDeskState>) {
    const next = { ...state, ...patch };
    setState(next);
    setStored(saveDeskState(userId, world.id, next));
  }

  function togglePin() {
    if (!cardId) return;
    update({
      pins: pinned
        ? state.pins.filter((id) => id !== cardId)
        : [cardId, ...state.pins],
    });
  }

  function unpin(id: number) {
    update({ pins: state.pins.filter((item) => item !== id) });
  }

  function addNpc() {
    const name = npcName.trim().slice(0, 160);
    if (!name) {
      setNotice("Укажите имя быстрого NPC.");
      return;
    }
    if (state.npcs.length >= TABLE_NPC_LIMIT) {
      setNotice(
        `В столе не больше ${TABLE_NPC_LIMIT} быстрых NPC — перенесите их в итоги.`,
      );
      return;
    }
    update({
      npcs: [
        ...state.npcs,
        { name, detail: npcDetail.trim().slice(0, 1200) },
      ],
    });
    setNpcName("");
    setNpcDetail("");
    setNotice("");
  }

  function dropNpc(index: number) {
    update({ npcs: state.npcs.filter((_, i) => i !== index) });
  }

  /** «Перенести в итоги»: снимок заметки → sessionStorage → «Итоги игры». */
  function transfer() {
    const handoff = makeTableHandoff({
      world: world.id,
      user: userId,
      title: state.title,
      note: state.note,
      npcs: state.npcs,
    });
    if (!handoff.title.trim() && !handoff.note.trim() && handoff.npcs.length === 0) {
      setNotice(
        "Заметка пуста: укажите название события, напишите, что произошло, или добавьте быстрого NPC.",
      );
      return;
    }
    try {
      window.sessionStorage.setItem(
        TABLE_HANDOFF_KEY,
        JSON.stringify(handoff),
      );
    } catch {
      setNotice(
        "Браузер не дал сохранить перенос. Разрешите хранилище сайта и повторите.",
      );
      return;
    }
    window.location.assign(quickHref);
  }

  return (
    <div className={s.desk}>
      <div className={s.panelTabs} aria-label="Панели стола мастера">
        {PANELS.map((item) => (
          <button
            key={item.key}
            type="button"
            className={item.key === panel ? s.tabActive : s.tab}
            aria-pressed={item.key === panel}
            onClick={() => setPanel(item.key)}
          >
            {item.label}
          </button>
        ))}
      </div>

      <div className={s.grid} data-panel={panel}>
        <section className={s.records} aria-labelledby="table-records-title">
          <h2 className={s.panelTitle} id="table-records-title">
            Записи мира
          </h2>
          <p className={s.hint}>
            Закреплённое и недавнее хранятся в этом браузере.
          </p>

          {pins.length > 0 && (
            <>
              <h3 className={s.sub}>Закреплённое</h3>
              <ul className={s.list}>
                {pins.map((record) => (
                  <li key={record.id}>
                    <a
                      href={href(record.id)}
                      aria-current={record.id === cardId ? "page" : undefined}
                    >
                      <span aria-hidden="true">
                        {entityType(record.type)?.glyph ?? "·"}
                      </span>{" "}
                      {record.name}
                    </a>
                    <button
                      type="button"
                      className={s.mini}
                      aria-label={`Открепить «${record.name}»`}
                      onClick={() => unpin(record.id)}
                    >
                      ✕
                    </button>
                  </li>
                ))}
              </ul>
            </>
          )}

          {recent.length > 0 && (
            <>
              <h3 className={s.sub}>Недавнее</h3>
              <ul className={s.list}>
                {recent.map((record) => (
                  <li key={record.id}>
                    <a
                      href={href(record.id)}
                      aria-current={record.id === cardId ? "page" : undefined}
                    >
                      <span aria-hidden="true">
                        {entityType(record.type)?.glyph ?? "·"}
                      </span>{" "}
                      {record.name}
                    </a>
                  </li>
                ))}
              </ul>
            </>
          )}

          <h3 className={s.sub}>Все записи</h3>
          {records.length === 0 ? (
            <p
              className={recordsFailed ? s.alert : s.hint}
              role={recordsFailed ? "alert" : undefined}
            >
              {recordsFailed
                ? "Не удалось загрузить записи мира — это не значит, что мир пуст. Обновите страницу или попробуйте позже."
                : "В этом мире пока нет доступных записей канона."}
            </p>
          ) : (
            <>
              <label className={s.search}>
                <span>Найти по названию</span>
                <input
                  type="search"
                  value={filter}
                  onChange={(event) => setFilter(event.target.value)}
                  placeholder="Название записи"
                />
              </label>
              {shown.length === 0 ? (
                <p className={s.hint}>Ничего не нашлось.</p>
              ) : (
                <ul className={s.list}>
                  {shown.map((record) => (
                    <li key={record.id}>
                      <a
                        href={href(record.id)}
                        aria-current={record.id === cardId ? "page" : undefined}
                      >
                        <span aria-hidden="true">
                          {entityType(record.type)?.glyph ?? "·"}
                        </span>{" "}
                        {record.name}
                      </a>
                    </li>
                  ))}
                </ul>
              )}
            </>
          )}
        </section>

        <section className={s.cardPanel} aria-labelledby="table-card-title">
          <div className={s.cardHead}>
            <h2 className={s.panelTitle} id="table-card-title">
              Карточка
            </h2>
            {card && cardId && (
              <button
                type="button"
                className={s.pinBtn}
                aria-pressed={pinned}
                onClick={togglePin}
              >
                {pinned ? "Открепить" : "Закрепить"}
              </button>
            )}
          </div>
          {card ? (
            <div className={s.card}>{card}</div>
          ) : (
            <p className={s.hint}>
              {cardId
                ? "Запись недоступна: возможно, её сняли с канона или закрыли доступ. Выберите другую слева."
                : recordsFailed
                  ? "Список записей не загрузился — открывать не из чего. Обновите страницу."
                  : records.length === 0
                    ? "В этом мире пока нет записей канона — открывать нечего."
                    : "Выберите запись слева — она откроется здесь."}
            </p>
          )}
        </section>

        <section className={s.notesPanel} aria-labelledby="table-notes-title">
          <h2 className={s.panelTitle} id="table-notes-title">
            Личные заметки
          </h2>

          {closed ? (
            <div className={s.closed}>
              <p role="status">
                Стол закрыт. В мир ничего не отправлено, отчёт не нужен.
                Заметка осталась у вас в браузере — её можно перенести в
                итоги или вернуться к работе.
              </p>
              <div className={s.actions}>
                <button
                  type="button"
                  className={s.primary}
                  onClick={transfer}
                >
                  Перенести в итоги
                </button>
                <button
                  type="button"
                  className={s.secondary}
                  onClick={() => setClosed(false)}
                >
                  Вернуться к столу
                </button>
              </div>
              {notice && (
                <p className={s.alert} role="alert">
                  {notice}
                </p>
              )}
            </div>
          ) : (
            <>
              <p className={s.hint}>
                Только для вас: живёт в этом браузере и ничего не отправляет.
                «Перенести в итоги» откроет «Итоги игры» с этим текстом и NPC —
                вводить заново не нужно.
              </p>

              <label className={s.field}>
                Название события
                <input
                  type="text"
                  maxLength={TABLE_TITLE_LIMIT}
                  value={state.title}
                  onChange={(event) => update({ title: event.target.value })}
                  placeholder="Короткое название партии — подставится в «Итоги игры» (пусто — возьмётся первая строка заметки)"
                />
              </label>
              <label className={s.field}>
                Что произошло в игре?
                <textarea
                  rows={10}
                  maxLength={40000}
                  value={state.note}
                  onChange={(event) => update({ note: event.target.value })}
                  placeholder="Короткие пометки по ходу партии…"
                />
              </label>
              <p className={stored ? s.hint : s.alert} role={stored ? undefined : "alert"}>
                {stored
                  ? "Сохранено в этом браузере."
                  : "Браузер не сохраняет ввод — не закрывайте страницу, пока не перенесёте заметку в итоги."}
              </p>

              <fieldset className={s.npcBlock}>
                <legend>Быстрый NPC</legend>
                <label className={s.field}>
                  Имя
                  <input
                    maxLength={160}
                    value={npcName}
                    onChange={(event) => setNpcName(event.target.value)}
                    placeholder="Например, Тирра из порта"
                  />
                </label>
                <label className={s.field}>
                  Деталь (необязательно)
                  <input
                    maxLength={1200}
                    value={npcDetail}
                    onChange={(event) => setNpcDetail(event.target.value)}
                    placeholder="Чем запомнился"
                  />
                </label>
                <button
                  type="button"
                  className={s.secondary}
                  onClick={addNpc}
                >
                  Добавить NPC
                </button>
                {state.npcs.length > 0 && (
                  <ul className={s.npcList}>
                    {state.npcs.map((npc, index) => (
                      <li key={`${index}:${npc.name}`}>
                        <span>
                          <b>{npc.name}</b>
                          {npc.detail ? ` — ${npc.detail}` : ""}
                        </span>
                        <button
                          type="button"
                          className={s.mini}
                          aria-label={`Убрать NPC «${npc.name}»`}
                          onClick={() => dropNpc(index)}
                        >
                          ✕
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
                <p className={s.hint}>
                  NPC станет последствием типа «Персонаж» в «Итогах игры».
                </p>
              </fieldset>

              {notice && (
                <p className={s.alert} role="alert">
                  {notice}
                </p>
              )}

              <div className={s.actions}>
                <button
                  type="button"
                  className={s.primary}
                  onClick={transfer}
                >
                  Перенести в итоги
                </button>
                <button
                  type="button"
                  className={s.secondary}
                  onClick={() => setClosed(true)}
                >
                  Завершить стол
                </button>
              </div>
            </>
          )}
        </section>
      </div>
    </div>
  );
}
