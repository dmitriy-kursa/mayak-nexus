"use client";
import { useEffect, useRef, useState } from "react";
import { entityType, entityTypes, visibilityLabels } from "@/lib/entities";
import {
  TABLE_HANDOFF_KEY,
  TABLE_NOTE_FALLBACK,
  clearDeskNote,
  handoffEventTitle,
  parseTableHandoff,
  tableHandoffItems,
  type TableHandoff,
} from "@/lib/tableHandoff";
import { submitQuick } from "./actions";
import s from "../materials/desk.module.css";

type World = { id: number; name: string; job: string | null };

/** Своя запись этого мира, которую можно включить в пакет как «изменить существующее» (GAME-01). */
type Existing = {
  id: number;
  name: string;
  type: string;
  world: number;
  /** Запись на доработке (needsChanges), иначе черновик. */
  revision: boolean;
};

/** Максимум последствий в одном пакете — как на сервере (QUICK_ITEMS_LIMIT). */
const ITEM_LIMIT = 20;

type NewItem = {
  key: string;
  kind: "new";
  /** Уже сохранённый черновик последствия: id и метка времени. */
  id?: number;
  stamp?: string;
  type: string;
  name: string;
  summary: string;
  text: string;
};

type ExistingItem = {
  key: string;
  kind: "existing";
  id: number;
  name: string;
  type: string;
  revision: boolean;
};

type Item = NewItem | ExistingItem;

let seq = 0;
const nextKey = () => `it-${(seq += 1)}-${Date.now().toString(36)}`;

const blankItem = (): NewItem => ({
  key: nextKey(),
  kind: "new",
  type: "event",
  name: "",
  summary: "",
  text: "",
});

/**
 * Короткая форма «после игры»: мир, название события, дата партии,
 * что произошло и что изменилось. Оформление статей можно отложить —
 * запись уже станет черновиком или заявкой Куратору.
 *
 * GAME-01 (v0.6.6): здесь же собирается пакет последствий — новые записи
 * и свои черновики или записи на доработке. Всё уходит Куратору одним
 * пакетом заявок; отправка одной транзакцией не публикует часть.
 */
export function QuickForm({
  worlds,
  initialWorld,
  owner,
  today,
  affected,
  canMultiverse,
  existing,
}: {
  worlds: World[];
  initialWorld: number;
  owner: boolean;
  today: string;
  /** Опубликованные миры для выбора затронутых (v0.6.0). */
  affected: { id: number; name: string }[];
  /** Мультивселенское событие доступно Администратору и Хранителю. */
  canMultiverse: boolean;
  /** Свои черновики и записи на доработке для «Изменить существующее» (GAME-01). */
  existing: Existing[];
}) {
  const [world, setWorld] = useState(String(initialWorld));
  const [name, setName] = useState("");
  const [date, setDate] = useState(today);
  const [happened, setHappened] = useState("");
  const [changed, setChanged] = useState("");
  const [visibility, setVisibility] = useState("gm");
  const [scope, setScope] = useState("world");
  const [affectedWorlds, setAffectedWorlds] = useState<number[]>([]);
  const [items, setItems] = useState<Item[]>([]);
  const [pick, setPick] = useState("");
  const [saved, setSaved] = useState<{ id: number; stamp: string } | null>(
    null,
  );
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [done, setDone] = useState<"" | "draft" | "sent">("");
  /** TABLE-01 (v0.6.7): заметка и быстрые NPC, перенесённые со «Стола мастера». */
  const [fromTable, setFromTable] = useState<TableHandoff | null>(null);
  /** v0.6.8: защита от повторной отправки, пока первый запрос ещё не вернулся. */
  const inFlight = useRef(false);

  // Перенос со «Стола мастера» — не заявка: форма только заполняется, а
  // сохраняет и отправляет её мастер. Снимок переноса одноразовый.
  useEffect(() => {
    try {
      const raw = window.sessionStorage.getItem(TABLE_HANDOFF_KEY);
      if (!raw) return;
      window.sessionStorage.removeItem(TABLE_HANDOFF_KEY);
      const handoff = parseTableHandoff(raw);
      if (!handoff || handoff.world !== initialWorld) return;
      const moved = tableHandoffItems(handoff, ITEM_LIMIT);
      // TABLE-01: название события, записанное на столе, подставляется как есть —
      // мастеру не нужно вводить его заново.
      // Название события из поля стола, а если оно не заполнено — из первой строки заметки.
      const eventTitle = handoffEventTitle(handoff);
      if (eventTitle) setName(eventTitle);
      if (handoff.note.trim()) setHappened(handoff.note);
      else if (moved.length) setHappened(TABLE_NOTE_FALLBACK);
      if (moved.length) {
        setItems((prev) => [
          ...prev,
          ...moved.slice(0, Math.max(0, ITEM_LIMIT - prev.length)).map((item) => ({
            key: nextKey(),
            kind: "new" as const,
            type: item.type,
            name: item.name,
            summary: item.summary,
            text: item.text,
          })),
        ]);
      }
      setFromTable(handoff);
    } catch {
      // хранилище недоступно — форма открывается как обычно
    }
  }, [initialWorld]);

  const current = worlds.find((item) => String(item.id) === world) ?? worlds[0];
  // Секретную информацию ведёт Куратор мира, Тайну — только Хранитель.
  const options = Object.entries(visibilityLabels).filter(([key]) =>
    key === "owner" ? owner : key !== "secret" || current?.job !== "Мастер",
  );
  const worldNumber = Number(world);
  // «Изменить существующее» — только свои черновики и записи на доработке этого мира.
  const candidates = existing.filter((item) => item.world === worldNumber);
  const locked = busy || done === "sent";
  const full = items.length >= ITEM_LIMIT;
  const newItems = items.filter((item): item is NewItem => item.kind === "new");
  const existingItems = items.filter(
    (item): item is ExistingItem => item.kind === "existing",
  );
  const recipientWorlds =
    scope === "crossworld"
      ? affected
          .filter((item) => affectedWorlds.includes(item.id))
          .map((item) => item.name)
      : [];

  const edit =
    (setter: (value: string) => void) =>
    (
      event: React.ChangeEvent<
        HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement
      >,
    ) => {
      setter(event.target.value);
      setDone("");
    };

  function touch() {
    setDone("");
  }

  function changeWorld(value: string) {
    setWorld(value);
    setDone("");
    setPick("");
    // Сохранённое событие и последствия привязаны к прежнему миру — начинаем заново.
    setSaved(null);
    setItems((prev) =>
      prev.flatMap<NewItem>((item) =>
        item.kind === "new"
          ? [{ ...item, id: undefined, stamp: undefined }]
          : [],
      ),
    );
    const next = worlds.find((item) => String(item.id) === value);
    if (visibility === "secret" && next?.job === "Мастер") setVisibility("gm");
  }

  function addItem() {
    if (locked || full) return;
    setItems((prev) => [...prev, blankItem()]);
    setError("");
    touch();
  }

  function pickExisting(value: string) {
    setPick("");
    if (locked || full) return;
    const id = Number(value);
    const found = candidates.find((item) => item.id === id);
    if (!found) return;
    if (items.some((item) => item.kind === "existing" && item.id === id)) {
      setError("Эта запись уже в пакете.");
      return;
    }
    setError("");
    touch();
    setItems((prev) => [
      ...prev,
      {
        key: nextKey(),
        kind: "existing",
        id: found.id,
        name: found.name,
        type: found.type,
        revision: found.revision,
      },
    ]);
  }

  function dropItem(key: string) {
    if (locked) return;
    setItems((prev) => prev.filter((item) => item.key !== key));
    touch();
  }

  function editItem(key: string, field: "type" | "name" | "summary" | "text", value: string) {
    setItems((prev) =>
      prev.map((item) =>
        item.kind === "new" && item.key === key ? { ...item, [field]: value } : item,
      ),
    );
    touch();
  }

  async function submit(send: boolean) {
    if (busy || inFlight.current) return;
    setError("");
    setDone("");
    if (!name.trim()) {
      setError("Укажите название события.");
      return;
    }
    if (send && !happened.trim()) {
      setError(
        "Опишите, что произошло: без этого Куратор не сможет рассмотреть заявку.",
      );
      return;
    }
    for (const item of items) {
      if (item.kind !== "new") continue;
      if (!item.name.trim()) {
        setError("Укажите название последствия или уберите пустую строку.");
        return;
      }
      if (!item.summary.trim() && !item.text.trim()) {
        setError(
          `Опишите последствие «${item.name.trim()}»: без текста Куратор не сможет его рассмотреть.`,
        );
        return;
      }
    }
    setBusy(true);
    inFlight.current = true;
    const result = await submitQuick({
      id: saved?.id,
      stamp: saved?.stamp,
      world: worldNumber,
      name,
      date,
      happened,
      changed,
      visibility,
      scope,
      affectedWorlds,
      items: items.map((item) =>
        item.kind === "existing"
          ? { kind: "existing" as const, id: item.id }
          : {
              kind: "new" as const,
              id: item.id,
              stamp: item.stamp,
              type: item.type,
              name: item.name.trim(),
              summary: item.summary,
              text: item.text,
            },
      ),
      send,
    }).catch(() => null);
    inFlight.current = false;
    setBusy(false);
    if (!result || result.error || !result.id || !result.stamp) {
      setError(
        result?.error ??
          "Не удалось связаться с сервером. Текст остался в форме — попробуйте ещё раз.",
      );
      return;
    }
    // Новые последствия после сохранения становятся черновиками: запоминаем id и метку,
    // чтобы следующее сохранение правило их же, а не заводило дубли.
    const stamps = result.items ?? [];
    if (stamps.length) {
      setItems((prev) => {
        let index = 0;
        return prev.map((item) => {
          if (item.kind !== "new") return item;
          const stamp = stamps[index++];
          return stamp ? { ...item, id: stamp.id, stamp: stamp.stamp } : item;
        });
      });
    }
    setSaved({ id: result.id, stamp: result.stamp });
    setDone(send ? "sent" : "draft");
    // Итоги сохранены — перенесённая заметка стола больше не нужна (повторный
    // перенос не заведёт дублей). Закрепления и «Недавнее» остаются.
    if (fromTable) {
      clearDeskNote(fromTable.user, fromTable.world);
      setFromTable(null);
    }
  }

  return (
    <section className={s.card}>
      <form
        className={s.form}
        onSubmit={(event) => {
          event.preventDefault();
          void submit(false);
        }}
      >
        {fromTable && (
          <p role="status">
            {fromTable.title.trim()
              ? "Заметка перенесена со «Стола мастера»: название — в «Название события», текст — в «Что произошло?»"
              : handoffEventTitle(fromTable)
                ? "Заметка перенесена со «Стола мастера»: название — из первой строки заметки, текст — в «Что произошло?»"
                : "Заметка перенесена со «Стола мастера»: текст — в «Что произошло?»"}
            {fromTable.npcs.length > 0
              ? `, быстрые NPC (${fromTable.npcs.length}) — последствиями ниже`
              : ""}
            . Проверьте текст и сохраните или отправьте — до этого ничего не
            создано.
          </p>
        )}
        <div className={s.pair}>
          <label>
            Мир
            <select
              name="world"
              value={world}
              onChange={(event) => changeWorld(event.target.value)}
            >
              {worlds.map((item) => (
                <option key={item.id} value={item.id}>
                  {item.name}
                </option>
              ))}
            </select>
          </label>
          <label>
            Дата игры
            <input
              type="date"
              name="date"
              max="2100-12-31"
              value={date}
              onChange={edit(setDate)}
            />
          </label>
        </div>

        <label>
          Название события
          <input
            name="name"
            required
            maxLength={160}
            value={name}
            onChange={edit(setName)}
            placeholder="Например, Открытие новой звёздной системы"
          />
        </label>

        <label>
          Что произошло
          <textarea
            name="happened"
            rows={3}
            maxLength={1200}
            value={happened}
            onChange={edit(setHappened)}
            placeholder="Коротко: что случилось за столом"
          />
        </label>

        <label>
          Что изменилось в мире
          <textarea
            name="changed"
            rows={6}
            maxLength={40000}
            value={changed}
            onChange={edit(setChanged)}
            placeholder="Последствия для мира: что теперь известно, что разрушено, кто появился"
          />
        </label>

        <div className={s.pair}>
          <label>
            Уровень информации
            <select
              name="visibility"
              value={visibility}
              onChange={edit(setVisibility)}
            >
              {options.map(([key, text]) => (
                <option key={key} value={key}>
                  {text}
                </option>
              ))}
            </select>
          </label>
          <label>
            Масштаб события
            <select
              name="scope"
              value={scope}
              onChange={(event) => {
                setScope(event.target.value);
                setDone("");
              }}
            >
              <option value="world">Внутримировое</option>
              <option value="crossworld">Межмировое</option>
              {canMultiverse && (
                <option value="multiverse">Мультивселенская</option>
              )}
            </select>
          </label>
        </div>

        {scope === "crossworld" && (
          <div>
            <span className={s.legend}>Затронутые миры</span>
            {!affected.filter((item) => String(item.id) !== world).length && (
              <p className={s.hint}>
                Других опубликованных миров пока нет — межмировое событие
                завести некуда.
              </p>
            )}
            {affected
              .filter((item) => String(item.id) !== world)
              .map((item) => (
                <label key={item.id} className={s.check}>
                  <input
                    type="checkbox"
                    checked={affectedWorlds.includes(item.id)}
                    onChange={(event) => {
                      setAffectedWorlds(
                        event.target.checked
                          ? [...affectedWorlds, item.id]
                          : affectedWorlds.filter((id) => id !== item.id),
                      );
                      setDone("");
                    }}
                  />
                  <span>{item.name}</span>
                </label>
              ))}
            <p className={s.hint}>
              Кураторы этих миров согласуют изменения, а утверждает их
              Администратор или Хранитель.
            </p>
          </div>
        )}

        <fieldset className={s.links}>
          <legend className={s.legend}>Последствия игры</legend>
          <p className={s.hint}>
            Кроме события можно сразу отправить его последствия: новые записи
            или свои черновики и записи на доработке. Всё уйдёт Куратору одним
            пакетом; после отправки состав пакета изменить нельзя.
          </p>
          {items.length > 0 && (
            <div className={s.packageList}>
              {items.map((item) =>
                item.kind === "existing" ? (
                  <div className={s.packageItem} key={item.key}>
                    <p className={s.packageHead}>
                      <span className={s.packageMark}>
                        {item.revision ? "На доработке" : "Черновик"}
                      </span>{" "}
                      {entityType(item.type)?.glyph ?? "·"} {item.name}
                    </p>
                    <p className={s.hint}>
                      Ваша существующая запись этого мира. Правки — в{" "}
                      <a href={`/workspace/materials?id=${item.id}`}>
                        большом редакторе
                      </a>
                      , здесь она только включается в пакет.
                    </p>
                    <div className={s.packageBar}>
                      <button
                        type="button"
                        disabled={locked}
                        onClick={() => dropItem(item.key)}
                      >
                        Убрать из пакета
                      </button>
                    </div>
                  </div>
                ) : (
                  <div className={s.packageItem} key={item.key}>
                    <p className={s.packageHead}>
                      <span className={s.packageMark}>Новое</span>{" "}
                      {entityType(item.type)?.glyph ?? "·"}{" "}
                      {item.name.trim() || "Без названия"}
                    </p>
                    <div className={s.pair}>
                      <label>
                        Тип записи
                        <select
                          value={item.type}
                          disabled={locked}
                          onChange={(event) =>
                            editItem(item.key, "type", event.target.value)
                          }
                        >
                          {entityTypes.map((type) => (
                            <option key={type.value} value={type.value}>
                              {type.singular}
                            </option>
                          ))}
                        </select>
                      </label>
                      <label>
                        Название последствия
                        <input
                          maxLength={160}
                          value={item.name}
                          disabled={locked}
                          onChange={(event) =>
                            editItem(item.key, "name", event.target.value)
                          }
                          placeholder="Например, Разрушенный порт"
                        />
                      </label>
                    </div>
                    <label>
                      Кратко для очереди
                      <textarea
                        rows={2}
                        maxLength={1200}
                        value={item.summary}
                        disabled={locked}
                        onChange={(event) =>
                          editItem(item.key, "summary", event.target.value)
                        }
                        placeholder="Одна-две строки: что это за последствие"
                      />
                    </label>
                    <label>
                      Текст последствия
                      <textarea
                        rows={4}
                        maxLength={40000}
                        value={item.text}
                        disabled={locked}
                        onChange={(event) =>
                          editItem(item.key, "text", event.target.value)
                        }
                        placeholder="Что теперь известно, что разрушено, кто появился"
                      />
                    </label>
                    <div className={s.packageBar}>
                      <button
                        type="button"
                        disabled={locked}
                        onClick={() => dropItem(item.key)}
                      >
                        Убрать последствие
                      </button>
                    </div>
                  </div>
                ),
              )}
            </div>
          )}
          <div className={s.packageBar}>
            <button type="button" disabled={locked || full} onClick={addItem}>
              Добавить последствие
            </button>
            <label className={s.packagePick}>
              Изменить существующее
              <select
                value={pick}
                disabled={locked || full || !candidates.length}
                onChange={(event) => pickExisting(event.target.value)}
              >
                <option value="">
                  {candidates.length
                    ? "— выберите запись —"
                    : "Нет своих черновиков и записей на доработке"}
                </option>
                {candidates.map((item) => (
                  <option key={item.id} value={item.id}>
                    {item.revision ? "На доработке" : "Черновик"} ·{" "}
                    {entityType(item.type)?.glyph ?? "·"} {item.name}
                  </option>
                ))}
              </select>
            </label>
          </div>
          <p className={s.hint}>
            В пакете последствий: {items.length} из {ITEM_LIMIT}. Независимые
            последствия можно отправить отдельными отправками.
          </p>
        </fieldset>

        {items.length > 0 && (
          <div className={s.packageSummary}>
            <p>
              <b>Пакет «Итоги игры: {name.trim() || "без названия"}»</b>
            </p>
            <p>
              Новых записей: {newItems.length}
              {newItems.length > 0 &&
                ` — ${newItems
                  .map((item) => item.name.trim() || "без названия")
                  .join(", ")}`}
              .
            </p>
            <p>
              Изменяемых записей: {existingItems.length}
              {existingItems.length > 0 &&
                ` — ${existingItems.map((item) => item.name).join(", ")}`}
              .
            </p>
            <p>
              Мир: {current?.name ?? "—"}
              {recipientWorlds.length > 0 &&
                `; затронуты миры: ${recipientWorlds.join(", ")}`}
              .
            </p>
            <p>
              Получатели: Куратор мира {current?.name ?? "—"}
              {recipientWorlds.length > 0 &&
                ` и Кураторы миров ${recipientWorlds.join(", ")}`}
              .
            </p>
          </div>
        )}

        <p>
          Черновик виден только вам. Отправленная заявка попадёт Куратору мира
          и появится у вас в разделе «На рассмотрении».
        </p>
        {error && <p role="alert">{error}</p>}
        {done === "draft" && (
          <p role="status">
            Черновик сохранён.{" "}
            {saved && (
              <a href={`/workspace/materials?id=${saved.id}`}>
                Открыть материал →
              </a>
            )}
          </p>
        )}
        {done === "sent" && (
          <p role="status">
            Заявка{items.length > 0 ? " и последствия" : ""} отправлена
            Куратору.{" "}
            <a href="/workspace/materials?tab=waiting">Мои материалы →</a>
          </p>
        )}
        <div>
          <button
            type="button"
            disabled={locked}
            onClick={() => void submit(false)}
          >
            {busy ? "Сохраняем…" : "Сохранить черновик"}
          </button>
          <button
            type="button"
            disabled={locked}
            onClick={() => void submit(true)}
          >
            {busy ? "Отправляем…" : "Отправить Куратору"}
          </button>
        </div>
      </form>
    </section>
  );
}
