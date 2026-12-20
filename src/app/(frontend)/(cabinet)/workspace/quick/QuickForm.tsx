"use client";
import { useState } from "react";
import { visibilityLabels } from "@/lib/entities";
import { submitQuick } from "./actions";
import s from "../materials/desk.module.css";

type World = { id: number; name: string; job: string | null };

/**
 * Короткая форма «после игры»: мир, название события, дата партии,
 * что произошло и что изменилось. Оформление статей можно отложить —
 * запись уже станет черновиком или заявкой Куратору.
 */
export function QuickForm({
  worlds,
  initialWorld,
  owner,
  today,
  affected,
  canMultiverse,
}: {
  worlds: World[];
  initialWorld: number;
  owner: boolean;
  today: string;
  /** Опубликованные миры для выбора затронутых (v0.6.0). */
  affected: { id: number; name: string }[];
  /** Мультивселенское событие доступно Администратору и Хранителю. */
  canMultiverse: boolean;
}) {
  const [world, setWorld] = useState(String(initialWorld));
  const [name, setName] = useState("");
  const [date, setDate] = useState(today);
  const [happened, setHappened] = useState("");
  const [changed, setChanged] = useState("");
  const [visibility, setVisibility] = useState("gm");
  const [scope, setScope] = useState("world");
  const [affectedWorlds, setAffectedWorlds] = useState<number[]>([]);
  const [saved, setSaved] = useState<{ id: number; stamp: string } | null>(
    null,
  );
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [done, setDone] = useState<"" | "draft" | "sent">("");

  const current = worlds.find((item) => String(item.id) === world) ?? worlds[0];
  // Секретную информацию ведёт Куратор мира, Тайну — только Хранитель.
  const options = Object.entries(visibilityLabels).filter(([key]) =>
    key === "owner" ? owner : key !== "secret" || current?.job !== "Мастер",
  );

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

  function changeWorld(value: string) {
    setWorld(value);
    setDone("");
    const next = worlds.find((item) => String(item.id) === value);
    if (visibility === "secret" && next?.job === "Мастер") setVisibility("gm");
  }

  async function submit(send: boolean) {
    if (busy) return;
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
    setBusy(true);
    const result = await submitQuick({
      id: saved?.id,
      stamp: saved?.stamp,
      world: Number(world),
      name,
      date,
      happened,
      changed,
      visibility,
      scope,
      affectedWorlds,
      send,
    });
    setBusy(false);
    if (result.error || !result.id || !result.stamp) {
      setError(
        result.error ??
          "Не удалось сохранить заявку. Текст остался в форме — попробуйте ещё раз.",
      );
      return;
    }
    setSaved({ id: result.id, stamp: result.stamp });
    setDone(send ? "sent" : "draft");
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
                <option value="multiverse">Мультивселенское</option>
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
            Заявка отправлена Куратору.{" "}
            <a href="/workspace/materials?tab=waiting">Мои материалы →</a>
          </p>
        )}
        <div>
          <button
            type="button"
            disabled={busy}
            onClick={() => void submit(false)}
          >
            {busy ? "Сохраняем…" : "Сохранить черновик"}
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={() => void submit(true)}
          >
            {busy ? "Отправляем…" : "Отправить Куратору"}
          </button>
        </div>
      </form>
    </section>
  );
}
